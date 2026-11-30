export type ZxingQrReader = {
  read: (image: ImageData) => Promise<string | null>;
};

let readerPromise: Promise<ZxingQrReader> | null = null;

export function loadZxingQrReader(): Promise<ZxingQrReader> {
  readerPromise ??= createZxingQrReader();

  const attempt = readerPromise;

  attempt.catch(() => {
    if (readerPromise === attempt) readerPromise = null;
  });

  return attempt;
}

async function createZxingQrReader(): Promise<ZxingQrReader> {
  const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([
    import("zxing-wasm/reader"),
    import("zxing-wasm/reader/zxing_reader.wasm?url"),
  ]);

  await prepareZXingModule({ overrides: { locateFile: () => wasmUrl }, fireImmediately: true });

  return {
    async read(image) {
      const [result] = await readBarcodes(image, {
        formats: ["QRCode"],
        tryHarder: true,
        tryRotate: true,
        tryInvert: true,
        maxNumberOfSymbols: 1,
      });

      return result?.text ?? null;
    },
  };
}
