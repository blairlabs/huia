import { Clock, Data, Effect } from "effect";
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
      return "This image could not be read. Use another image.";
    case "Encode":
    case "WebP":
      return "This image could not be saved as WebP. Use another image.";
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

/** Starts a browser API call; a synchronous throw, such as a missing API, is a defect, and only the returned promise's rejection becomes `onFailure`. */
const attempt = <A, E>(start: () => Promise<A>, onFailure: (cause: unknown) => E) =>
  // eslint-disable-next-line effecttsgo/lazy-promise-in-effect-sync -- starting the call apart from awaiting it keeps a synchronous throw a defect.
  Effect.flatMap(Effect.sync(start), (pending) =>
    Effect.tryPromise({ try: () => pending, catch: onFailure }),
  );

const decodeImage = (file: File, operation: ImageResizeOperation) =>
  Effect.acquireRelease(
    attempt(
      () => createImageBitmap(file),
      (cause) =>
        failure(operation, "Unreadable", "createImageBitmap could not decode the image", cause),
    ),
    (bitmap) => Effect.sync(() => bitmap.close()),
  );

const drawResizedImage = Effect.fnUntraced(function* (
  bitmap: ImageBitmap,
  width: number,
  height: number,
  operation: ImageResizeOperation,
): Effect.fn.Return<OffscreenCanvas, ImageResizeFailed> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");

  if (!context) return yield* failure(operation, "Canvas", "Canvas 2D context unavailable");

  context.drawImage(bitmap, 0, 0, width, height);

  return canvas;
});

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

const readImageBytes = (read: () => Promise<ArrayBuffer>) =>
  attempt(read, (cause) =>
    failure("isAnimatedEventImage", "ReadFailed", "Could not read the image file", cause),
  );

/**
 * Detects whether a WebP or PNG `File` contains animation flags/chunks (`WEBPVP8X` animation bit or PNG `acTL` before `IDAT`).
 *
 * @returns Whether the image is animated, or fails with `ImageResizeFailed` (`ReadFailed`) when the file's bytes cannot be read.
 */
export const isAnimatedEventImage = Effect.fnUntraced(function* (
  file: File,
): Effect.fn.Return<boolean, ImageResizeFailed> {
  if (file.type === "image/webp") {
    const header = new Uint8Array(yield* readImageBytes(() => file.slice(0, 21).arrayBuffer()));
    const decoder = new TextDecoder();

    return (
      decoder.decode(header.subarray(0, 4)) === "RIFF" &&
      decoder.decode(header.subarray(8, 16)) === "WEBPVP8X" &&
      ((header[20] ?? 0) & 2) !== 0
    );
  }

  if (file.type !== "image/png") return false;

  const bytes = new Uint8Array(yield* readImageBytes(() => file.arrayBuffer()));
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
});

type EncodedEventImage =
  | { kind: "responsive"; variants: { width: number; blob: Blob }[] }
  | { kind: "original"; file: File };

const encodeEventImageVariants = Effect.fnUntraced(function* (
  file: File,
  bitmap: ImageBitmap,
): Effect.fn.Return<EncodedEventImage, ImageResizeFailed> {
  if (bitmap.width === 0 || bitmap.height === 0)
    return yield* failure("resizeEventImage", "Unreadable", "Decoded image has no pixels");

  const variants: { width: number; blob: Blob }[] = [];
  let totalBytes = 0;

  for (const { width, height } of eventImageSizes(bitmap.width, bitmap.height)) {
    const canvas = yield* drawResizedImage(bitmap, width, height, "resizeEventImage");

    const blob = yield* convertCanvasToBlob(
      canvas,
      { type: "image/webp", quality: 0.8 },
      "resizeEventImage",
    );

    if (blob.type === "image/png" && blob.size > 0) return { kind: "original", file };

    if (blob.type !== "image/webp" || blob.size === 0)
      return yield* failure(
        "resizeEventImage",
        "WebP",
        `convertToBlob returned ${blob.size} bytes of "${blob.type}"`,
      );

    totalBytes += blob.size;

    if (totalBytes > EVENT_IMAGE_MAX_BYTES)
      return yield* failure(
        "resizeEventImage",
        "TooLarge",
        `Encoded variants total ${totalBytes} bytes`,
      );

    variants.push({ width, blob });
  }

  return { kind: "responsive", variants };
});

/**
 * Validates an Event image against `EVENT_IMAGE_MAX_BYTES` and encodes responsive WebP variants, returning the original file unchanged when animated or when OffscreenCanvas WebP encoding is unavailable. The decoded bitmap is closed however encoding ends.
 *
 * @returns The responsive variants or the original file, or fails with `ImageResizeFailed`: `TooLarge` for an oversized file or variant total, `ReadFailed` or `Unreadable` when the image cannot be read or decoded, `Canvas` without a 2D context, and `Encode` or `WebP` when encoding fails.
 */
export const resizeEventImage = Effect.fnUntraced(function* (
  file: File,
): Effect.fn.Return<EncodedEventImage, ImageResizeFailed> {
  if (file.size > EVENT_IMAGE_MAX_BYTES)
    return yield* failure("resizeEventImage", "TooLarge", `Image file is ${file.size} bytes`);

  if (
    !("createImageBitmap" in globalThis) ||
    !("OffscreenCanvas" in globalThis) ||
    !("convertToBlob" in OffscreenCanvas.prototype)
  )
    return { kind: "original", file };

  if (yield* isAnimatedEventImage(file)) return { kind: "original", file };

  return yield* Effect.scoped(
    Effect.flatMap(decodeImage(file, "resizeEventImage"), (bitmap) =>
      encodeEventImageVariants(file, bitmap),
    ),
  );
});

/**
 * Scales an image down to fit within `maxSize` pixels on its longest edge without upscaling and re-encodes it as WebP (falling back to PNG). The decoded bitmap is closed once it is drawn.
 *
 * @returns The resized file, or fails with `ImageResizeFailed`: `TooLarge` above `RESIZE_IMAGE_MAX_BYTES`, `Unreadable` when the image cannot be decoded, `Canvas` without a 2D context, and `Encode` when encoding fails.
 */
export const resizeImage = Effect.fnUntraced(function* (
  file: File,
  {
    maxSize = 256,
    quality = 0.8,
    fileNameStem,
  }: { maxSize?: number; quality?: number; fileNameStem?: string } = {},
): Effect.fn.Return<File, ImageResizeFailed> {
  if (file.size > RESIZE_IMAGE_MAX_BYTES)
    return yield* failure("resizeImage", "TooLarge", `Image file is ${file.size} bytes`);

  const canvas = yield* Effect.scoped(
    Effect.flatMap(decodeImage(file, "resizeImage"), (bitmap) => {
      const longest = Math.max(bitmap.width, bitmap.height);

      if (longest === 0)
        return Effect.fail(failure("resizeImage", "Unreadable", "Decoded image has no pixels"));

      const scale = Math.min(1, maxSize / longest);

      return drawResizedImage(
        bitmap,
        Math.round(bitmap.width * scale),
        Math.round(bitmap.height * scale),
        "resizeImage",
      );
    }),
  );

  const webp = yield* convertCanvasToBlob(canvas, { type: "image/webp", quality }, "resizeImage");

  const blob =
    webp.size > 0 ? webp : yield* convertCanvasToBlob(canvas, { type: "image/png" }, "resizeImage");

  const stem = fileNameStem ?? (file.name.replace(/\.[^.]*$/, "") || "image");
  const extension = blob.type === "image/png" ? "png" : "webp";

  return new File([blob], `${stem}.${extension}`, {
    type: blob.type,
    lastModified: yield* Clock.currentTimeMillis,
  });
});
