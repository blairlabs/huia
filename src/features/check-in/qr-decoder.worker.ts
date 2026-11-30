import type { QrDecodeRequest, QrDecodeResponse } from "@/features/check-in/qr-decoder-protocol";
import { loadZxingQrReader, type ZxingQrReader } from "@/features/check-in/zxing-qr-reader";

declare const postMessage: (message: QrDecodeResponse) => void;

const canvas = new OffscreenCanvas(1, 1);
const context = canvas.getContext("2d", { willReadFrequently: true });

let reader: ZxingQrReader | null = null;

const readerReady = (async () => {
  try {
    reader = await loadZxingQrReader();
    postMessage({ type: "ready" });
  } catch {
    postMessage({ type: "unavailable" });
  }
})();

async function decode(id: number, bitmap: ImageBitmap) {
  try {
    await readerReady;

    if (!reader || !context) {
      postMessage({ type: "decoded", id, value: null });

      return;
    }

    if (canvas.width !== bitmap.width) canvas.width = bitmap.width;

    if (canvas.height !== bitmap.height) canvas.height = bitmap.height;

    context.drawImage(bitmap, 0, 0);

    const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const value = await reader.read(image);

    postMessage({ type: "decoded", id, value });
  } catch {
    postMessage({ type: "failed", id });
  } finally {
    bitmap.close();
  }
}

addEventListener("message", (event: MessageEvent<QrDecodeRequest>) => {
  void decode(event.data.id, event.data.bitmap);
});
