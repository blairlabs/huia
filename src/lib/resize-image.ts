import { ConvexError } from "convex/values";
import { EVENT_IMAGE_MAX_DECODED_PIXELS, eventImageSizes } from "@/shared/event-image-widths";
import { EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";

const UNREADABLE_IMAGE = "This image could not be read. Choose another image.";

const MAX_INPUT_BYTES = 5 * 1024 * 1024;

async function decodeImage(file: File) {
  return await createImageBitmap(file).catch(() => {
    throw new ConvexError(UNREADABLE_IMAGE);
  });
}

function drawResizedImage(bitmap: ImageBitmap, width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");

  if (!context) throw new Error("Canvas 2D context unavailable");

  context.drawImage(bitmap, 0, 0, width, height);

  return canvas;
}

export async function resizeEventImage(file: File) {
  if (file.size > EVENT_IMAGE_MAX_BYTES) throw new ConvexError("Image must be under 4 MB");

  const bitmap = await decodeImage(file);

  try {
    if (bitmap.width * bitmap.height > EVENT_IMAGE_MAX_DECODED_PIXELS) {
      throw new ConvexError("Event image must be no more than 24 megapixels");
    }

    if (bitmap.width === 0 || bitmap.height === 0) throw new ConvexError(UNREADABLE_IMAGE);

    const variants: { width: number; blob: Blob }[] = [];
    let totalBytes = 0;

    for (const { width, height } of eventImageSizes(bitmap.width, bitmap.height)) {
      const canvas = drawResizedImage(bitmap, width, height);

      const blob = await canvas
        .convertToBlob({ type: "image/webp", quality: 0.8 })
        .catch(() => null);

      if (!blob || blob.type !== "image/webp" || blob.size === 0) {
        throw new ConvexError("This image could not be saved as WebP. Choose another image.");
      }

      totalBytes += blob.size;

      if (totalBytes > EVENT_IMAGE_MAX_BYTES) throw new ConvexError("Image must be under 4 MB");

      variants.push({ width, blob });
    }

    return variants;
  } finally {
    bitmap.close();
  }
}

export async function resizeImage(
  file: File,
  { maxSize = 256, quality = 0.8 }: { maxSize?: number; quality?: number } = {},
): Promise<Blob> {
  if (file.size > MAX_INPUT_BYTES) {
    throw new ConvexError("Image must be under 5 MB");
  }

  const bitmap = await decodeImage(file);
  const longest = Math.max(bitmap.width, bitmap.height);

  if (longest === 0) {
    bitmap.close();
    throw new ConvexError(UNREADABLE_IMAGE);
  }

  const scale = Math.min(1, maxSize / longest);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  try {
    const canvas = drawResizedImage(bitmap, width, height);
    const webp = await canvas.convertToBlob({ type: "image/webp", quality });

    if (webp.size > 0) return webp;

    return await canvas.convertToBlob({ type: "image/png" });
  } finally {
    bitmap.close();
  }
}
