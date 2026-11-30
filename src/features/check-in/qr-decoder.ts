import type { QrDecodeRequest, QrDecodeResponse } from "@/features/check-in/qr-decoder-protocol";
import { loadZxingQrReader } from "@/features/check-in/zxing-qr-reader";

type BarcodeFormat = "qr_code";

type DetectedBarcode = {
  rawValue?: string;
};

type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>;
};

type BarcodeDetectorConstructor = new (options: {
  formats: BarcodeFormat[];
}) => BarcodeDetectorInstance;

declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorConstructor;
  }
}

export type QrDetector = {
  detect: (source: HTMLVideoElement) => Promise<string | null>;
  close: () => void;
};

const WORKER_START_TIMEOUT_MS = 8000;

export async function createQrDetector(): Promise<QrDetector | null> {
  return (
    (await createWorkerDetector()) ?? (await createMainThreadDetector()) ?? createNativeDetector()
  );
}

async function createWorkerDetector(): Promise<QrDetector | null> {
  if (
    !("Worker" in globalThis) ||
    !("OffscreenCanvas" in globalThis) ||
    !("createImageBitmap" in globalThis)
  ) {
    return null;
  }

  let worker: Worker;

  try {
    worker = new Worker(new URL("./qr-decoder.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }

  const pending = new Map<number, (value: string | null) => void>();
  let nextId = 1;
  let closed = false;
  let settleStart: ((started: boolean) => void) | null = null;

  const started = new Promise<boolean>((resolve) => {
    settleStart = resolve;
  });

  const timeout = window.setTimeout(() => settleStart?.(false), WORKER_START_TIMEOUT_MS);

  const settle = (wasStarted: boolean) => {
    window.clearTimeout(timeout);
    settleStart?.(wasStarted);
  };

  worker.addEventListener("message", (event: MessageEvent<QrDecodeResponse>) => {
    const data = event.data;

    if (data.type === "ready") {
      settle(true);

      return;
    }

    if (data.type === "unavailable") {
      settle(false);

      return;
    }

    pending.get(data.id)?.(data.value);
    pending.delete(data.id);
  });

  worker.addEventListener("error", () => settle(false));

  if (!(await started)) {
    worker.terminate();

    return null;
  }

  return {
    async detect(source) {
      const bitmap = await createImageBitmap(source);

      return await new Promise<string | null>((resolve) => {
        if (closed) {
          bitmap.close();
          resolve(null);

          return;
        }

        const id = nextId++;
        pending.set(id, resolve);
        worker.postMessage({ id, bitmap } satisfies QrDecodeRequest, [bitmap]);
      });
    },
    close() {
      closed = true;
      worker.terminate();

      for (const resolve of pending.values()) resolve(null);
      pending.clear();
    },
  };
}

async function createMainThreadDetector(): Promise<QrDetector | null> {
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) return null;

  try {
    await loadZxingQrReader();
  } catch {
    return null;
  }

  return {
    async detect(source) {
      const width = source.videoWidth;
      const height = source.videoHeight;

      if (!width || !height) return null;

      if (canvas.width !== width) canvas.width = width;

      if (canvas.height !== height) canvas.height = height;

      context.drawImage(source, 0, 0, width, height);

      const reader = await loadZxingQrReader();

      return await reader.read(context.getImageData(0, 0, width, height));
    },
    close() {},
  };
}

function createNativeDetector(): QrDetector | null {
  const Detector = window.BarcodeDetector;

  if (!Detector) return null;

  try {
    const detector = new Detector({ formats: ["qr_code"] });

    return {
      async detect(source) {
        const [code] = await detector.detect(source);

        return code?.rawValue ?? null;
      },
      close() {},
    };
  } catch {
    return null;
  }
}
