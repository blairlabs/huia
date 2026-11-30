import { prepareZXingModule, readBarcodes, type ReaderOptions } from "zxing-wasm/reader";
import zxingReaderWasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";

export type QrDecodeRequest = {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
};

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

const READER_OPTIONS: ReaderOptions = {
  formats: ["QRCode"],
  maxNumberOfSymbols: 1,
  tryHarder: true,
};

// SAFETY: this module only runs as the scanner's dedicated worker.
// eslint-disable-next-line typescript/no-unsafe-type-assertion -- the worker scope is intentionally narrower than globalThis.
const workerScope = globalThis as WorkerScope;

const zxingReady = prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith(".wasm") ? zxingReaderWasmUrl : prefix + path,
  },
  fireImmediately: true,
});

void zxingReady.catch(() => {
  workerScope.postMessage({ type: "decoder-error" }, []);
});

workerScope.addEventListener("message", (event) => {
  void decodeFrame(event.data);
});

async function decodeFrame(request: QrDecodeRequest) {
  let value: string | null = null;

  try {
    await zxingReady;
    const pixels = new Uint8ClampedArray(request.buffer);
    const imageData = new ImageData(pixels, request.width, request.height);
    const [code] = await readBarcodes(imageData, READER_OPTIONS);

    value = code?.text ?? null;
  } catch {
  } finally {
    workerScope.postMessage({ type: "decode-result", id: request.id, value }, []);
  }
}
