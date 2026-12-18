import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import {
  ZXING_READER_OPTIONS,
  createDecodeFailureTracker,
  locateZxingReaderWasm,
} from "@/features/check-in/qr-zxing-shared";

/** Frame sent to the QR decoder worker with its scan id, pixel dimensions, and RGBA pixel buffer. */
export type QrDecodeRequest = {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
};

/** Message the QR decoder worker posts back: a decode result for the request id or a fatal decoder error. */
export type QrWorkerResponse =
  | { type: "decode-result"; id: number; value: string | null }
  | { type: "decoder-error" };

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

void zxingReady.catch(() => {
  workerScope.postMessage({ type: "decoder-error" }, []);
});

workerScope.addEventListener("message", (event) => {
  void decodeFrame(event.data);
});

const failureTracker = createDecodeFailureTracker(() => {
  workerScope.postMessage({ type: "decoder-error" }, []);
});

async function decodeFrame(request: QrDecodeRequest) {
  let value: string | null = null;

  try {
    await zxingReady;
    const pixels = new Uint8ClampedArray(request.buffer);
    const imageData = new ImageData(pixels, request.width, request.height);
    const [code] = await readBarcodes(imageData, ZXING_READER_OPTIONS);

    value = code?.text ?? null;
    failureTracker.reportSuccess();
  } catch {
    failureTracker.reportFailure();
  } finally {
    workerScope.postMessage({ type: "decode-result", id: request.id, value }, []);
  }
}
