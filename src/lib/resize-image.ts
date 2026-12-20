import { Data, Result } from "effect";
import { eventImageSizes } from "@/shared/event-image-widths";
import { EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";
import { casesHandled } from "@/shared/defects";
import { imageTooLargeMessage } from "@/shared/image-bytes";

/** Maximum accepted input file size in bytes before client-side image resizing. */
export const RESIZE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

type ImageResizeOperation = "isAnimatedEventImage" | "resizeImage" | "resizeEventImage";

/** Failure returned when an image cannot be read, resized, or encoded for upload. */
export class ImageResizeFailed extends Data.TaggedError("ImageResizeFailed")<{
  readonly operation: ImageResizeOperation;
  readonly reason: "TooLarge" | "Unreadable" | "ReadFailed" | "Canvas" | "Encode" | "WebP";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * Translates an image resize failure into the message shown to the uploader. A `Canvas` failure is a
 * defect the caller throws, so it has no message.
 */
export function imageResizeFailureMessage(
  operation: ImageResizeOperation,
  reason: Exclude<ImageResizeFailed["reason"], "Canvas">,
): string {
  switch (reason) {
    case "TooLarge":
      return operation === "resizeEventImage"
        ? imageTooLargeMessage("Image", EVENT_IMAGE_MAX_BYTES)
        : imageTooLargeMessage("Image", RESIZE_IMAGE_MAX_BYTES);
    case "Unreadable":
    case "ReadFailed":
      return "This image could not be read. Choose another image.";
    case "Encode":
    case "WebP":
      return "This image could not be saved as WebP. Choose another image.";
    default:
      return casesHandled(reason, "Unknown image resize failure reason");
  }
}

function failure(
  operation: ImageResizeOperation,
  reason: ImageResizeFailed["reason"],
  message: string,
  cause?: unknown,
) {
  return new ImageResizeFailed({ operation, reason, message, cause });
}

async function attempt<A, E>(
  operation: () => Promise<A>,
  onFailure: (cause: unknown) => E,
): Promise<Result.Result<A, E>> {
  return await operation().then(Result.succeed, (cause: unknown) => Result.fail(onFailure(cause)));
}

const decodeImage = (file: File, operation: ImageResizeOperation) =>
  attempt(
    () => createImageBitmap(file),
    (cause) =>
      failure(operation, "Unreadable", "createImageBitmap could not decode the image", cause),
  );

function drawResizedImage(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  operation: ImageResizeOperation,
): Result.Result<OffscreenCanvas, ImageResizeFailed> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");

  if (!context) return Result.fail(failure(operation, "Canvas", "Canvas 2D context unavailable"));

  context.drawImage(bitmap, 0, 0, width, height);

  return Result.succeed(canvas);
}

const convertCanvasToBlob = (
  canvas: OffscreenCanvas,
  options: ImageEncodeOptions,
  operation: ImageResizeOperation,
) =>
  attempt(
    () => canvas.convertToBlob(options),
    (cause) =>
      failure(
        operation,
        "Encode",
        `convertToBlob rejected encoding ${String(options.type)}`,
        cause,
      ),
  );

/** Detects whether a WebP or PNG `File` contains animation flags/chunks (`WEBPVP8X` animation bit or PNG `acTL` before `IDAT`). */
export async function isAnimatedEventImage(
  file: File,
): Promise<Result.Result<boolean, ImageResizeFailed>> {
  if (file.type === "image/webp") {
    const bytes = await attempt(
      () => file.slice(0, 21).arrayBuffer(),
      (cause) =>
        failure("isAnimatedEventImage", "ReadFailed", "Could not read the image file", cause),
    );

    if (Result.isFailure(bytes)) return Result.fail(bytes.failure);

    const header = new Uint8Array(bytes.success);
    const decoder = new TextDecoder();

    return Result.succeed(
      decoder.decode(header.subarray(0, 4)) === "RIFF" &&
        decoder.decode(header.subarray(8, 16)) === "WEBPVP8X" &&
        ((header[20] ?? 0) & 2) !== 0,
    );
  }

  if (file.type !== "image/png") return Result.succeed(false);

  const bytesResult = await attempt(
    () => file.arrayBuffer(),
    (cause) =>
      failure("isAnimatedEventImage", "ReadFailed", "Could not read the image file", cause),
  );

  if (Result.isFailure(bytesResult)) return Result.fail(bytesResult.failure);

  const bytes = new Uint8Array(bytesResult.success);
  const chunks = new DataView(bytes.buffer);
  const decoder = new TextDecoder();

  if (bytes.length < 8 || chunks.getUint32(0) !== 0x89504e47 || chunks.getUint32(4) !== 0x0d0a1a0a)
    return Result.succeed(false);

  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = chunks.getUint32(offset);
    const next = offset + 12 + length;

    if (next > bytes.length) return Result.succeed(false);

    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));

    if (type === "IDAT" || type === "IEND") return Result.succeed(false);

    if (type === "acTL") return Result.succeed(length === 8);

    offset = next;
  }

  return Result.succeed(false);
}

type EncodedEventImage =
  | { kind: "responsive"; variants: { width: number; blob: Blob }[] }
  | { kind: "original"; file: File };

/** Validates an Event image against `EVENT_IMAGE_MAX_BYTES` and encodes responsive WebP variants, returning the original file unchanged when animated or when OffscreenCanvas WebP encoding is unavailable. */
export async function resizeEventImage(
  file: File,
): Promise<Result.Result<EncodedEventImage, ImageResizeFailed>> {
  if (file.size > EVENT_IMAGE_MAX_BYTES)
    return Result.fail(failure("resizeEventImage", "TooLarge", `Image file is ${file.size} bytes`));

  if (
    !("createImageBitmap" in globalThis) ||
    !("OffscreenCanvas" in globalThis) ||
    !("convertToBlob" in OffscreenCanvas.prototype)
  )
    return Result.succeed({ kind: "original", file });

  const animated = await isAnimatedEventImage(file);

  if (Result.isFailure(animated)) return Result.fail(animated.failure);

  if (animated.success) return Result.succeed({ kind: "original", file });

  const decoded = await decodeImage(file, "resizeEventImage");

  if (Result.isFailure(decoded)) return Result.fail(decoded.failure);

  const bitmap = decoded.success;

  try {
    if (bitmap.width === 0 || bitmap.height === 0)
      return Result.fail(failure("resizeEventImage", "Unreadable", "Decoded image has no pixels"));

    const variants: { width: number; blob: Blob }[] = [];
    let totalBytes = 0;

    for (const { width, height } of eventImageSizes(bitmap.width, bitmap.height)) {
      const canvas = drawResizedImage(bitmap, width, height, "resizeEventImage");

      if (Result.isFailure(canvas)) return Result.fail(canvas.failure);

      const converted = await convertCanvasToBlob(
        canvas.success,
        { type: "image/webp", quality: 0.8 },
        "resizeEventImage",
      );

      if (Result.isFailure(converted)) return Result.fail(converted.failure);

      const blob = converted.success;

      if (blob.type === "image/png" && blob.size > 0)
        return Result.succeed({ kind: "original", file });

      if (blob.type !== "image/webp" || blob.size === 0)
        return Result.fail(
          failure(
            "resizeEventImage",
            "WebP",
            `convertToBlob returned ${blob.size} bytes of "${blob.type}"`,
          ),
        );

      totalBytes += blob.size;

      if (totalBytes > EVENT_IMAGE_MAX_BYTES)
        return Result.fail(
          failure("resizeEventImage", "TooLarge", `Encoded variants total ${totalBytes} bytes`),
        );

      variants.push({ width, blob });
    }

    return Result.succeed({ kind: "responsive", variants });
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
): Promise<Result.Result<File, ImageResizeFailed>> {
  if (file.size > RESIZE_IMAGE_MAX_BYTES)
    return Result.fail(failure("resizeImage", "TooLarge", `Image file is ${file.size} bytes`));

  const decoded = await decodeImage(file, "resizeImage");

  if (Result.isFailure(decoded)) return Result.fail(decoded.failure);

  const bitmap = decoded.success;
  const longest = Math.max(bitmap.width, bitmap.height);

  if (longest === 0) {
    bitmap.close();

    return Result.fail(failure("resizeImage", "Unreadable", "Decoded image has no pixels"));
  }

  const scale = Math.min(1, maxSize / longest);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  let drawn: Result.Result<OffscreenCanvas, ImageResizeFailed>;

  try {
    drawn = drawResizedImage(bitmap, width, height, "resizeImage");
  } finally {
    bitmap.close();
  }

  if (Result.isFailure(drawn)) return Result.fail(drawn.failure);

  const webp = await convertCanvasToBlob(
    drawn.success,
    { type: "image/webp", quality },
    "resizeImage",
  );

  if (Result.isFailure(webp)) return Result.fail(webp.failure);

  const png =
    webp.success.size > 0
      ? webp
      : await convertCanvasToBlob(drawn.success, { type: "image/png" }, "resizeImage");

  if (Result.isFailure(png)) return Result.fail(png.failure);

  const blob = png.success;
  const stem = fileNameStem ?? (file.name.replace(/\.[^.]*$/, "") || "image");
  const extension = blob.type === "image/png" ? "png" : "webp";

  return Result.succeed(
    new File([blob], `${stem}.${extension}`, {
      type: blob.type,
      lastModified: Date.now(),
    }),
  );
}
