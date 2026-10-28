// @react-pdf/renderer embeds only JPEG, PNG and SVG; uploaded logos may be WebP,
// so any URL is rasterised to a PNG data URL in the browser first. Results are
// cached by URL so repeated previews and the export reuse the same conversion.
const cache = new Map<string, Promise<string>>();

export function rasterizeToPng(url: string): Promise<string> {
  const cached = cache.get(url);

  if (cached) return cached;

  const promise = new Promise<string>((resolve, reject) => {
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
          resolve(canvas.toDataURL("image/png"));
        } catch (err) {
          reject(err);
        }
      },
      { once: true },
    );
    img.addEventListener("error", () => reject(new Error(`Could not load image: ${url}`)), {
      once: true,
    });
    img.src = url;
  });

  // Don't cache rejections, so a transient load failure can be retried later.
  promise.catch(() => cache.delete(url));
  cache.set(url, promise);

  return promise;
}
