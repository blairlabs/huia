type PdfJsModule = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfJsModule> | undefined;

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const pdfjs = await import("pdfjs-dist");
      const workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
}

export async function renderPdfFirstPageDataUrl(
  blobUrl: string,
  targetWidthPx: number,
  signal?: AbortSignal,
): Promise<string> {
  const pdfjs = await loadPdfJs();
  assertNotAborted(signal);

  const loadingTask = pdfjs.getDocument({ url: blobUrl });
  signal?.addEventListener(
    "abort",
    () => {
      void loadingTask.destroy();
    },
    { once: true },
  );

  const pdf = await loadingTask.promise;
  assertNotAborted(signal);

  const page = await pdf.getPage(1);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = (targetWidthPx * window.devicePixelRatio) / baseViewport.width;
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;

  await page.render({ canvas, viewport }).promise;
  assertNotAborted(signal);

  return canvas.toDataURL("image/png");
}
