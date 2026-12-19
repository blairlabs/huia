import { Data, Result } from "effect";
import type { BadgeImage } from "@/features/badges/badge-types";

/** Expected failure while loading or rasterizing a badge logo. */
export class ImageRasterizationError extends Data.TaggedError("ImageRasterizationError")<{
  readonly operation: "rasterizeToPng";
  readonly reason: "ImageUnreachable" | "CanvasUnavailable" | "CanvasFailed";
  readonly url: string;
  readonly cause?: unknown;
}> {}

const cache = new Map<string, Promise<Result.Result<BadgeImage, ImageRasterizationError>>>();

function fail(
  reason: ImageRasterizationError["reason"],
  url: string,
  cause?: unknown,
): ImageRasterizationError {
  return new ImageRasterizationError({ operation: "rasterizeToPng", reason, url, cause });
}

/**
 * Loads an image cross-origin and rasterizes it to a PNG data URL with its natural pixel dimensions, caching results per URL and evicting failed loads.
 *
 * @returns The rasterized image, or fails with `ImageRasterizationError` when the image cannot load or the canvas cannot encode it.
 */
export function rasterizeToPng(
  url: string,
): Promise<Result.Result<BadgeImage, ImageRasterizationError>> {
  const cached = cache.get(url);

  if (cached) return cached;

  const promise = new Promise<Result.Result<BadgeImage, ImageRasterizationError>>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.addEventListener(
      "load",
      () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");

        if (!ctx) return resolve(Result.fail(fail("CanvasUnavailable", url)));

        try {
          ctx.drawImage(img, 0, 0);
          resolve(
            Result.succeed({
              src: canvas.toDataURL("image/png"),
              widthPx: img.naturalWidth,
              heightPx: img.naturalHeight,
            }),
          );
        } catch (cause) {
          resolve(Result.fail(fail("CanvasFailed", url, cause)));
        }
      },
      { once: true },
    );
    img.addEventListener(
      "error",
      (event) => resolve(Result.fail(fail("ImageUnreachable", url, event))),
      { once: true },
    );
    img.src = url;
  });

  void promise.then(
    (result) => (Result.isFailure(result) ? cache.delete(url) : undefined),
    () => cache.delete(url),
  );
  cache.set(url, promise);

  return promise;
}
