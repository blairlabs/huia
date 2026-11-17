import { ConvexError } from "convex/values";

const UNREADABLE_IMAGE = "This image could not be read. Choose another image.";

const MAX_INPUT_BYTES = 5 * 1024 * 1024;

export async function resizeImage(
  file: File,
  { maxSize = 256, quality = 0.8 }: { maxSize?: number; quality?: number } = {},
): Promise<Blob> {
  if (file.size > MAX_INPUT_BYTES) {
    throw new ConvexError("Image must be under 5 MB");
  }

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ConvexError(UNREADABLE_IMAGE);
  });

  const longest = Math.max(bitmap.width, bitmap.height);

  if (longest === 0) {
    bitmap.close();
    throw new ConvexError(UNREADABLE_IMAGE);
  }

  const scale = Math.min(1, maxSize / longest);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");

  if (!context) {
    bitmap.close();
    throw new Error("Canvas 2D context unavailable");
  }

  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const webp = await canvas.convertToBlob({ type: "image/webp", quality });

  if (webp.size > 0) return webp;

  return await canvas.convertToBlob({ type: "image/png" });
}
