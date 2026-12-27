import { Result } from "effect";
import { QrDecoderError } from "@/features/check-in/qr-decoder-protocol";
import { scanSizeFor } from "@/features/check-in/qr-zxing-shared";

function unreadableFrame(cause?: unknown) {
  return Result.fail(
    new QrDecoderError({
      operation: "captureFrame",
      decoder: "worker",
      reason: "WorkerUnreadableFrame",
      message: "The QR decoder worker could not read pixels from the camera frame.",
      cause,
    }),
  );
}

/**
 * Creates a reader that closes each transferred frame before decoding starts. A cleared first
 * pixel stays transparent if the browser silently fails to draw.
 *
 * @returns A reader that yields pixels or a `QrDecoderError` (`WorkerUnreadableFrame`) when the worker cannot draw or read them.
 */
export function createVideoFrameReader() {
  let canvas: OffscreenCanvas | undefined;

  return (frame: VideoFrame) => {
    try {
      const size = scanSizeFor(frame.displayWidth, frame.displayHeight);

      if (!size) return unreadableFrame();

      canvas ??= new OffscreenCanvas(1, 1);
      const context = canvas.getContext("2d", { willReadFrequently: true });

      if (!context) return unreadableFrame();

      if (canvas.width !== size.width) canvas.width = size.width;

      if (canvas.height !== size.height) canvas.height = size.height;

      context.clearRect(0, 0, 1, 1);
      context.drawImage(frame, 0, 0, size.width, size.height);
      const pixels = context.getImageData(0, 0, size.width, size.height);

      return pixels.data[3] === 0 ? unreadableFrame() : Result.succeed(pixels);
    } catch (cause) {
      return unreadableFrame(cause);
    } finally {
      frame.close();
    }
  };
}
