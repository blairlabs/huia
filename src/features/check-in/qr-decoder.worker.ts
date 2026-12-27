import { Effect, Result } from "effect";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { createVideoFrameReader } from "@/features/check-in/qr-frame-reader";
import { describeWorkerError } from "@/lib/worker-error";
import type { WorkerErrorDetails } from "@/lib/worker-error";
import type { QrDecodeRequest, QrWorkerResponse } from "@/features/check-in/qr-decoder-protocol";
import {
  ZXING_READER_OPTIONS,
  createDecodeFailureTracker,
  locateZxingReaderWasm,
} from "@/features/check-in/qr-zxing-shared";

type WorkerScope = {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<QrDecodeRequest>) => void,
  ) => void;
  postMessage: (message: QrWorkerResponse, transfer: Transferable[]) => void;
};

// SAFETY: this module only runs as the scanner's dedicated worker.
// eslint-disable-next-line typescript/no-unsafe-type-assertion -- the worker scope is intentionally narrower than globalThis.
const workerScope = globalThis as WorkerScope;
const readVideoFrame = createVideoFrameReader();

const zxingReady = prepareZXingModule({
  overrides: { locateFile: locateZxingReaderWasm },
  fireImmediately: true,
});

void zxingReady.catch((cause: unknown) => {
  workerScope.postMessage(
    { type: "decoder-error", reason: "InitializationFailed", error: describeWorkerError(cause) },
    [],
  );
});

workerScope.addEventListener("message", (event) => {
  Effect.runFork(
    decodeFrame(event.data).pipe(
      Effect.flatMap((response) => Effect.sync(() => workerScope.postMessage(response, []))),
    ),
  );
});

let lastDecodeFailure: WorkerErrorDetails = {
  name: "UnknownError",
  message: "No decode failure recorded",
};

const failureTracker = createDecodeFailureTracker(() => {
  workerScope.postMessage(
    { type: "decoder-error", reason: "DecodeFailed", error: lastDecodeFailure },
    [],
  );
});

/** Decodes one frame; every request gets exactly one `decode-result` or `decode-failed` response. */
function decodeFrame(request: QrDecodeRequest): Effect.Effect<QrWorkerResponse> {
  // eslint-disable-next-line effecttsgo/global-error-in-effect-catch -- WorkerErrorDetails is the plain name and message posted to the page, not an Error.
  return Effect.tryPromise({
    try: async (): Promise<QrWorkerResponse> => {
      const pixels =
        "frame" in request
          ? readVideoFrame(request.frame)
          : Result.succeed(
              new ImageData(new Uint8ClampedArray(request.buffer), request.width, request.height),
            );

      if (Result.isFailure(pixels)) {
        return {
          type: "decode-failed",
          id: request.id,
          reason: "WorkerUnreadableFrame",
          error: describeWorkerError(pixels.failure.cause ?? pixels.failure),
        };
      }

      await zxingReady;
      const [code] = await readBarcodes(pixels.success, ZXING_READER_OPTIONS);
      failureTracker.reportSuccess();

      return { type: "decode-result", id: request.id, value: code?.text ?? null };
    },
    catch: describeWorkerError,
  }).pipe(
    Effect.catch((cause) =>
      Effect.sync((): QrWorkerResponse => {
        lastDecodeFailure = cause;
        failureTracker.reportFailure();

        return { type: "decode-failed", id: request.id, error: cause };
      }),
    ),
  );
}
