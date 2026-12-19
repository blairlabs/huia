import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { describeWorkerError } from "@/features/check-in/qr-decoder-protocol";
import type {
  QrDecodeRequest,
  QrWorkerErrorDetails,
  QrWorkerResponse,
} from "@/features/check-in/qr-decoder-protocol";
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
  void decodeFrame(event.data);
});

let lastDecodeFailure: QrWorkerErrorDetails = {
  name: "UnknownError",
  message: "No decode failure recorded",
};

const failureTracker = createDecodeFailureTracker(() => {
  workerScope.postMessage(
    { type: "decoder-error", reason: "DecodeFailed", error: lastDecodeFailure },
    [],
  );
});

async function decodeFrame(request: QrDecodeRequest) {
  let response: QrWorkerResponse;

  try {
    await zxingReady;
    const pixels = new Uint8ClampedArray(request.buffer);
    const imageData = new ImageData(pixels, request.width, request.height);
    const [code] = await readBarcodes(imageData, ZXING_READER_OPTIONS);

    failureTracker.reportSuccess();
    response = { type: "decode-result", id: request.id, value: code?.text ?? null };
  } catch (cause) {
    lastDecodeFailure = describeWorkerError(cause);
    failureTracker.reportFailure();
    response = { type: "decode-failed", id: request.id, error: lastDecodeFailure };
  }

  workerScope.postMessage(response, []);
}
