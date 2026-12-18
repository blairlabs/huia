import type { BadgeImage } from "@/features/badges/badge-types";

const cache = new Map<string, Promise<BadgeImage>>();

/**
 * Loads an image cross-origin and rasterizes it to a PNG data URL with its natural pixel dimensions, caching results per URL and evicting failed loads.
 */
export function rasterizeToPng(url: string): Promise<BadgeImage> {
  const cached = cache.get(url);

  if (cached) return cached;

  const promise = new Promise<BadgeImage>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.addEventListener(
      "load",
      () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");

          if (!ctx) {
            reject(new Error("Canvas 2D context unavailable"));

            return;
          }

          ctx.drawImage(img, 0, 0);
          resolve({
            src: canvas.toDataURL("image/png"),
            widthPx: img.naturalWidth,
            heightPx: img.naturalHeight,
          });
        } catch (err) {
          reject(new Error(`Could not rasterize image: ${url}`, { cause: err }));
        }
      },
      { once: true },
    );
    img.addEventListener("error", () => reject(new Error(`Could not load image: ${url}`)), {
      once: true,
    });
    img.src = url;
  });

  promise.catch(() => cache.delete(url));
  cache.set(url, promise);

  return promise;
}
