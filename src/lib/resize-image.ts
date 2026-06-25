const MAX_INPUT_BYTES = 5 * 1024 * 1024;

export async function resizeImage(
  file: File,
  { maxSize = 256, quality = 0.8 }: { maxSize?: number; quality?: number } = {},
): Promise<Blob> {
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error("Image must be under 5 MB");
  }

  const bitmap = await createImageBitmap(file);
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest === 0) {
    bitmap.close();
    throw new Error("Image has zero dimensions");
  }
  const scale = Math.min(1, maxSize / longest);
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const webp = await canvas.convertToBlob({ type: "image/webp", quality });
  if (webp.size > 0) return webp;
  return canvas.convertToBlob({ type: "image/png" });
}
