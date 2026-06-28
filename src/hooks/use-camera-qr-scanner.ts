import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";

type BarcodeFormat = "qr_code";

type DetectedBarcode = {
  rawValue?: string;
};

type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>;
};

type QrDetector = {
  detect: (source: HTMLVideoElement) => Promise<string | null>;
};

type BarcodeDetectorConstructor = new (options: {
  formats: BarcodeFormat[];
}) => BarcodeDetectorInstance;

declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorConstructor;
  }
}

type UseCameraQrScannerOptions = {
  onScan: (value: string) => void;
  duplicateCooldownMs?: number;
};

const MAX_FALLBACK_SCAN_SIZE = 800;
const FALLBACK_SCAN_INTERVAL_MS = 200;

function createBarcodeDetector(): QrDetector | null {
  const Detector = window.BarcodeDetector;
  if (!Detector) return null;

  try {
    const detector = new Detector({ formats: ["qr_code"] });
    return {
      async detect(source) {
        const [code] = await detector.detect(source);
        return code?.rawValue ?? null;
      },
    };
  } catch {
    return null;
  }
}

type ScanSize = {
  width: number;
  height: number;
};

function getFallbackScanSize(source: HTMLVideoElement): ScanSize | null {
  const sourceWidth = source.videoWidth;
  const sourceHeight = source.videoHeight;
  if (!sourceWidth || !sourceHeight) return null;

  const scale = Math.min(1, MAX_FALLBACK_SCAN_SIZE / Math.max(sourceWidth, sourceHeight));
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

function resizeCanvas(canvas: HTMLCanvasElement, { width, height }: ScanSize) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

function decodeQrCode(imageData: ImageData, { width, height }: ScanSize) {
  return jsQR(imageData.data, width, height, { inversionAttempts: "dontInvert" })?.data ?? null;
}

function createCanvasQrDetector(): QrDetector | null {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;

  return {
    async detect(source) {
      const size = getFallbackScanSize(source);
      if (!size) return null;

      resizeCanvas(canvas, size);
      context.drawImage(source, 0, 0, size.width, size.height);
      return decodeQrCode(context.getImageData(0, 0, size.width, size.height), size);
    },
  };
}

export function useCameraQrScanner({
  onScan,
  duplicateCooldownMs = 2500,
}: UseCameraQrScannerOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastScanRef = useRef<{ value: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (!navigator.mediaDevices?.getUserMedia) {
      setSupported(false);
      return;
    }

    const barcodeDetector = createBarcodeDetector();
    const detector = barcodeDetector ?? createCanvasQrDetector();
    if (!detector) {
      setSupported(false);
      return;
    }
    const activeDetector = detector;

    let stream: MediaStream | null = null;
    let videoElement: HTMLVideoElement | null = null;
    let raf = 0;
    let cancelled = false;
    let scanning = false;
    let lastFallbackScanAt = 0;
    const usesNativeDetector = barcodeDetector !== null;

    function stopStream() {
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    }

    function shouldEmitScan(value: string) {
      const now = Date.now();
      const lastScan = lastScanRef.current;
      if (lastScan && lastScan.value === value && now - lastScan.at <= duplicateCooldownMs) {
        return false;
      }

      lastScanRef.current = { value, at: now };
      return true;
    }

    async function scanFrame() {
      const video = videoRef.current;
      if (!video || video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA || scanning) return;

      const now = performance.now();
      if (!usesNativeDetector && now - lastFallbackScanAt < FALLBACK_SCAN_INTERVAL_MS) return;
      lastFallbackScanAt = now;

      scanning = true;
      try {
        const value = await activeDetector.detect(video);
        if (value && shouldEmitScan(value)) onScanRef.current(value);
      } catch {
        // Detection can fail transiently while the video stream is changing frames.
      } finally {
        scanning = false;
      }
    }

    function tick() {
      void scanFrame();
      if (!cancelled) raf = window.requestAnimationFrame(tick);
    }

    async function start() {
      try {
        setError(null);
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });

        if (cancelled) {
          stopStream();
          return;
        }

        const video = videoRef.current;
        if (!video) {
          stopStream();
          return;
        }

        videoElement = video;
        video.srcObject = stream;
        await video.play();
        tick();
      } catch (err) {
        stopStream();
        if (cancelled) return;

        if (err instanceof DOMException) {
          if (err.name === "NotAllowedError" || err.name === "SecurityError") {
            setError("Camera access was denied.");
            return;
          }
          if (err.name === "NotFoundError" || err.name === "OverconstrainedError") {
            setError("No usable camera was found.");
            return;
          }
          if (err.name === "NotReadableError") {
            setError("The camera is already in use.");
            return;
          }
        }

        setError("The camera could not be started.");
      }
    }

    void start();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      stopStream();
      if (videoElement) videoElement.srcObject = null;
    };
  }, [duplicateCooldownMs]);

  return { error, supported, videoRef };
}
