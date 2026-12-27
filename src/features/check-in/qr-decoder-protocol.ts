import { Data, Result } from "effect";
import type { WorkerErrorDetails } from "@/lib/worker-error";
import { casesHandled } from "@/shared/defects";

/** Name of the decoder that produced a failure. */
export type QrDecoderName = "worker" | "main-thread" | "native";

/** Expected failure of the camera QR decoder cascade, classified by `reason` and carrying the underlying `cause`. */
export class QrDecoderError extends Data.TaggedError("QrDecoderError")<{
  readonly operation: "createDetector" | "initializeDecoder" | "captureFrame" | "decodeFrame";
  readonly decoder: QrDecoderName;
  /** Classification that determines whether to retry capture, change decoders, or keep scanning. */
  readonly reason:
    | "InitializationFailed"
    | "DecodeFailed"
    | "FrameCaptureFailed"
    | "WorkerStartFailed"
    | "WorkerCrashed"
    | "WorkerRejectedFrame"
    | "WorkerUnreadableFrame"
    | "WorkerSilent"
    | "DetectorUnsupported";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Frame sent to the QR decoder worker, which owns the transferred frame or pixel buffer. */
export type QrDecodeRequest = { id: number } & (
  | { frame: VideoFrame }
  | { width: number; height: number; buffer: ArrayBuffer }
);

/**
 * Message the QR decoder worker posts back. Every request id gets exactly one `decode-result` or
 * `decode-failed`; `decoder-error` reports that the decoder can no longer decode, either because
 * it never initialised or because decoding failed repeatedly.
 */
export type QrWorkerResponse =
  | { type: "decode-result"; id: number; value: string | null }
  | {
      type: "decode-failed";
      id: number;
      error: WorkerErrorDetails;
      reason?: "WorkerUnreadableFrame";
    }
  | {
      type: "decoder-error";
      reason: "InitializationFailed" | "DecodeFailed";
      error: WorkerErrorDetails;
    };

/** Outcome of decoding one camera frame: the QR value or `null` when none was found. */
export type QrDetectOutcome = Result.Result<string | null, QrDecoderError>;

/** A scan awaiting the worker's response for its request id. */
export type PendingQrScan = { resolve: (outcome: QrDetectOutcome) => void };

function workerFailure(
  operation: "initializeDecoder" | "captureFrame" | "decodeFrame",
  reason: "InitializationFailed" | "DecodeFailed" | "WorkerUnreadableFrame",
  error: WorkerErrorDetails,
) {
  return new QrDecoderError({
    operation,
    decoder: "worker",
    reason,
    message:
      reason === "WorkerUnreadableFrame"
        ? `The QR decoder worker could not read the camera frame (${error.name}: ${error.message}). Scanning continues with pixels.`
        : `The QR decoder worker reported ${error.name}. Reopen the scanner to try again.`,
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
          : Result.fail(
              workerFailure(
                response.reason === "WorkerUnreadableFrame" ? "captureFrame" : "decodeFrame",
                response.reason ?? "DecodeFailed",
                response.error,
              ),
            ),
      );

      return null;
    }

    default:
      return casesHandled(response);
  }
}
