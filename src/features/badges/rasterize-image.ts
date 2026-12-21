import { Data, Effect } from "effect";
import type { BadgeImage } from "@/features/badges/badge-types";
import { memoizeSuccesses } from "@/features/badges/memoize-successes";

/** Expected failure while loading or rasterizing a badge logo. */
export class ImageRasterizationError extends Data.TaggedError("ImageRasterizationError")<{
  readonly operation: "rasterizeToPng";
  readonly reason: "ImageUnreachable" | "CanvasUnavailable" | "CanvasFailed";
  readonly url: string;
  readonly cause?: unknown;
}> {}

function fail(
  reason: ImageRasterizationError["reason"],
  url: string,
  cause?: unknown,
): ImageRasterizationError {
  return new ImageRasterizationError({ operation: "rasterizeToPng", reason, url, cause });
}

function loadImage(url: string): Effect.Effect<HTMLImageElement, ImageRasterizationError> {
  return Effect.callback((resume) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.addEventListener("load", () => resume(Effect.succeed(img)), { once: true });
    img.addEventListener(
      "error",
      (event) => resume(Effect.fail(fail("ImageUnreachable", url, event))),
      { once: true },
    );
    img.src = url;
  });
}

function encodePng(
  img: HTMLImageElement,
  url: string,
): Effect.Effect<BadgeImage, ImageRasterizationError> {
  return Effect.gen(function* () {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");

    if (!ctx) return yield* fail("CanvasUnavailable", url);

    return yield* Effect.try({
      try: () => {
        ctx.drawImage(img, 0, 0);

        return {
          src: canvas.toDataURL("image/png"),
          widthPx: img.naturalWidth,
          heightPx: img.naturalHeight,
        };
      },
      catch: (cause) => fail("CanvasFailed", url, cause),
    });
  });
}

/**
 * Loads an image cross-origin and rasterizes it to a PNG data URL with its natural pixel dimensions, caching results per URL and evicting failed loads.
 *
 * @returns The rasterized image, or fails with `ImageRasterizationError` when the image cannot load or the canvas cannot encode it. A canvas that cannot be created is a defect.
 */
export const rasterizeToPng: (url: string) => Effect.Effect<BadgeImage, ImageRasterizationError> =
  memoizeSuccesses((url) => loadImage(url).pipe(Effect.flatMap((img) => encodePng(img, url))));
