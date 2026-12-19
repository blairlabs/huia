import { Data, Result } from "effect";
import { casesHandled } from "@/shared/defects";

/** Which decoder in the scanner's worker, main-thread, native cascade produced a failure. */
export type QrDecoderName = "worker" | "main-thread" | "native" | "cascade";

/** Expected failure of the camera QR decoder cascade, classified by `reason` and carrying the underlying `cause`. */
export class QrDecoderError extends Data.TaggedError("QrDecoderError")<{
  readonly operation:
    | "createDetector"
    | "initializeDecoder"
    | "captureFrame"
    | "decodeFrame"
    | "detect";
  readonly decoder: QrDecoderName;
  readonly reason:
    | "InitializationFailed"
    | "DecodeFailed"
    | "FrameCaptureFailed"
    | "WorkerStartFailed"
    | "WorkerCrashed"
    | "WorkerRejectedFrame"
    | "DetectorUnsupported"
    | "DecoderCrashed"
    | "Stopped"
    | "Unavailable";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Frame sent to the QR decoder worker with its scan id, pixel dimensions, and RGBA pixel buffer. */
export type QrDecodeRequest = {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
};

/** Serialisable description of an error thrown inside the decoder worker. */
export type QrWorkerErrorDetails = { name: string; message: string };

/**
 * Message the QR decoder worker posts back. Every request id gets exactly one `decode-result` or
 * `decode-failed`; `decoder-error` reports that the decoder can no longer decode, either because
 * it never initialised or because decoding failed repeatedly.
 */
export type QrWorkerResponse =
  | { type: "decode-result"; id: number; value: string | null }
  | { type: "decode-failed"; id: number; error: QrWorkerErrorDetails }
  | {
      type: "decoder-error";
      reason: "InitializationFailed" | "DecodeFailed";
      error: QrWorkerErrorDetails;
    };

/** Outcome of decoding one camera frame: the QR value or `null` when none was found. */
export type QrDetectOutcome = Result.Result<string | null, QrDecoderError>;

/** A scan awaiting the worker's response for its request id. */
export type PendingQrScan = { resolve: (outcome: QrDetectOutcome) => void };

/** Describes a thrown value as a serialisable name and message without including arbitrary data. */
export function describeWorkerError(cause: unknown): QrWorkerErrorDetails {
  if (cause instanceof Error) return { name: cause.name, message: cause.message };

  return { name: "UnknownError", message: "A non-error value was thrown" };
}

function workerFailure(
  operation: "initializeDecoder" | "decodeFrame",
  reason: "InitializationFailed" | "DecodeFailed",
  error: QrWorkerErrorDetails,
) {
  return new QrDecoderError({
    operation,
    decoder: "worker",
    reason,
    message: `The QR decoder worker reported ${error.name}. Reopen the scanner to try again.`,
    cause: error,
  });
}

/**
 * Settles the pending scan a worker response answers; responses for unknown ids are ignored.
 *
 * @returns The `QrDecoderError` when the worker reports the whole decoder failed, otherwise `null`.
 */
export function applyWorkerResponse(
  pendingScans: Map<number, PendingQrScan>,
  response: QrWorkerResponse,
): QrDecoderError | null {
  switch (response.type) {
    case "decoder-error":
      return workerFailure(
        response.reason === "InitializationFailed" ? "initializeDecoder" : "decodeFrame",
        response.reason,
        response.error,
      );
    case "decode-result":
    case "decode-failed": {
      const scan = pendingScans.get(response.id);

      if (!scan) return null;

      pendingScans.delete(response.id);
      scan.resolve(
        response.type === "decode-result"
          ? Result.succeed(response.value)
          : Result.fail(workerFailure("decodeFrame", "DecodeFailed", response.error)),
      );

      return null;
    }

    default:
      return casesHandled(response);
  }
}
