import { ConvexError } from "convex/values";
import { eventImageSizes } from "@/shared/event-image-widths";
import { EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";

const UNREADABLE_IMAGE = "This image could not be read. Choose another image.";

/** Maximum accepted input file size in bytes before client-side image resizing. */
export const RESIZE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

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

/** Detects whether a WebP or PNG `File` contains animation flags/chunks (`WEBPVP8X` animation bit or PNG `acTL` before `IDAT`). */
export async function isAnimatedEventImage(file: File) {
  if (file.type === "image/webp") {
    const header = new Uint8Array(await file.slice(0, 21).arrayBuffer());
    const decoder = new TextDecoder();

    return (
      decoder.decode(header.subarray(0, 4)) === "RIFF" &&
      decoder.decode(header.subarray(8, 16)) === "WEBPVP8X" &&
      ((header[20] ?? 0) & 2) !== 0
    );
  }

  if (file.type !== "image/png") return false;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunks = new DataView(bytes.buffer);
  const decoder = new TextDecoder();

  if (bytes.length < 8 || chunks.getUint32(0) !== 0x89504e47 || chunks.getUint32(4) !== 0x0d0a1a0a)
    return false;

  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = chunks.getUint32(offset);
    const next = offset + 12 + length;

    if (next > bytes.length) return false;

    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));

    if (type === "IDAT" || type === "IEND") return false;

    if (type === "acTL") return length === 8;

    offset = next;
  }

  return false;
}

type EncodedEventImage =
  | { kind: "responsive"; variants: { width: number; blob: Blob }[] }
  | { kind: "original"; file: File };

/** Validates an Event image against `EVENT_IMAGE_MAX_BYTES` and encodes responsive WebP variants, returning the original file unchanged when animated or when OffscreenCanvas WebP encoding is unavailable. */
export async function resizeEventImage(file: File): Promise<EncodedEventImage> {
  if (file.size > EVENT_IMAGE_MAX_BYTES) throw new ConvexError("Image must be under 4 MB");

  if (
    !("createImageBitmap" in globalThis) ||
    !("OffscreenCanvas" in globalThis) ||
    !("convertToBlob" in OffscreenCanvas.prototype) ||
    (await isAnimatedEventImage(file))
  )
    return { kind: "original", file };

  const bitmap = await decodeImage(file);

  try {
    if (bitmap.width === 0 || bitmap.height === 0) throw new ConvexError(UNREADABLE_IMAGE);

    const variants: { width: number; blob: Blob }[] = [];
    let totalBytes = 0;

    for (const { width, height } of eventImageSizes(bitmap.width, bitmap.height)) {
      const canvas = drawResizedImage(bitmap, width, height);

      const blob = await canvas
        .convertToBlob({ type: "image/webp", quality: 0.8 })
        .catch(() => null);

      if (blob?.type === "image/png" && blob.size > 0) return { kind: "original", file };

      if (!blob || blob.type !== "image/webp" || blob.size === 0) {
        throw new ConvexError("This image could not be saved as WebP. Choose another image.");
      }

      totalBytes += blob.size;

      if (totalBytes > EVENT_IMAGE_MAX_BYTES) throw new ConvexError("Image must be under 4 MB");

      variants.push({ width, blob });
    }

    return { kind: "responsive", variants };
  } finally {
    bitmap.close();
  }
}

/** Scales an image down to fit within `maxSize` pixels on its longest edge without upscaling and re-encodes it as WebP (falling back to PNG). */
export async function resizeImage(
  file: File,
  {
    maxSize = 256,
    quality = 0.8,
    fileNameStem,
  }: { maxSize?: number; quality?: number; fileNameStem?: string } = {},
): Promise<File> {
  if (file.size > RESIZE_IMAGE_MAX_BYTES) {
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

  let canvas: OffscreenCanvas;

  try {
    canvas = drawResizedImage(bitmap, width, height);
  } finally {
    bitmap.close();
  }

  const webp = await canvas.convertToBlob({ type: "image/webp", quality });
  const blob = webp.size > 0 ? webp : await canvas.convertToBlob({ type: "image/png" });
  const stem = fileNameStem ?? (file.name.replace(/\.[^.]*$/, "") || "image");
  const extension = blob.type === "image/png" ? "png" : "webp";

  return new File([blob], `${stem}.${extension}`, {
    type: blob.type,
    lastModified: Date.now(),
  });
}
