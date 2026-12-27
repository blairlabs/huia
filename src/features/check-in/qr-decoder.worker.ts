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
  let readPixels: () => ImageData;

  if ("frame" in request) {
    const pixels = readVideoFrame(request.frame);

    if (Result.isFailure(pixels)) {
      return Effect.succeed({
        type: "decode-failed",
        id: request.id,
        reason: "WorkerUnreadableFrame",
        error: describeWorkerError(pixels.failure.cause ?? pixels.failure),
      });
    }

    readPixels = () => pixels.success;
  } else {
    readPixels = () =>
      new ImageData(new Uint8ClampedArray(request.buffer), request.width, request.height);
  }

  // eslint-disable-next-line effecttsgo/global-error-in-effect-catch -- WorkerErrorDetails is the plain name and message posted to the page, not an Error.
  return Effect.tryPromise({
    try: async () => {
      await zxingReady;
      const [code] = await readBarcodes(readPixels(), ZXING_READER_OPTIONS);

      return code?.text ?? null;
    },
    catch: describeWorkerError,
  }).pipe(
    Effect.tap(() => Effect.sync(() => failureTracker.reportSuccess())),
    Effect.tapError((error) =>
      Effect.sync(() => {
        lastDecodeFailure = error;
        failureTracker.reportFailure();
      }),
    ),
    Effect.match({
      onSuccess: (value): QrWorkerResponse => ({ type: "decode-result", id: request.id, value }),
      onFailure: (error): QrWorkerResponse => ({ type: "decode-failed", id: request.id, error }),
    }),
  );
}
