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

// `requestVideoFrameCallback` is missing from some TypeScript DOM libraries
// and absent in some browsers, so the hook probes for it structurally.
type VideoFrameCallbackApi = {
  requestVideoFrameCallback: (callback: () => void) => number;
  cancelVideoFrameCallback: (handle: number) => void;
};

type UseCameraQrScannerOptions = {
  onScan: (value: string) => void;
  duplicateCooldownMs?: number;
};

const MAX_FALLBACK_SCAN_SIZE = 800;
const FALLBACK_SCAN_INTERVAL_MS = 200;
const NATIVE_SCAN_INTERVAL_MS = 100;

function hasVideoFrameCallbackApi(
  video: HTMLVideoElement,
): video is HTMLVideoElement & VideoFrameCallbackApi {
  return (
    typeof video.requestVideoFrameCallback === "function" &&
    typeof video.cancelVideoFrameCallback === "function"
  );
}

function readVideoFrameCallbackApi(video: HTMLVideoElement): VideoFrameCallbackApi | null {
  return hasVideoFrameCallbackApi(video) ? video : null;
}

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
    detect(source) {
      const size = getFallbackScanSize(source);

      if (!size) return Promise.resolve(null);

      resizeCanvas(canvas, size);
      context.drawImage(source, 0, 0, size.width, size.height);

      return Promise.resolve(
        decodeQrCode(context.getImageData(0, 0, size.width, size.height), size),
      );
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
      // Starts and stops the camera device, an external system, when the scanner is enabled.
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change, react/set-state-in-effect
      setSupported(false);

      return;
    }

    const barcodeDetector = createBarcodeDetector();
    const detector = barcodeDetector ?? createCanvasQrDetector();

    if (!detector) {
      // Starts and stops the camera device, an external system, when the scanner is enabled.
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change
      setSupported(false);

      return;
    }

    const activeDetector = detector;

    let stream: MediaStream | null = null;
    let videoElement: HTMLVideoElement | null = null;
    let videoFrameApi: VideoFrameCallbackApi | null = null;
    let frameRequest: number | null = null;
    let cancelled = false;
    let scanning = false;
    let lastScanAt = 0;
    const usesNativeDetector = barcodeDetector !== null;
    const scanIntervalMs = usesNativeDetector ? NATIVE_SCAN_INTERVAL_MS : FALLBACK_SCAN_INTERVAL_MS;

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

      if (now - lastScanAt < scanIntervalMs) return;
      lastScanAt = now;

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

    function cancelScheduledFrame() {
      if (frameRequest === null) return;

      if (videoFrameApi) videoFrameApi.cancelVideoFrameCallback(frameRequest);
      else window.cancelAnimationFrame(frameRequest);
      frameRequest = null;
    }

    function scheduleNextFrame() {
      if (cancelled || frameRequest !== null) return;

      if (!videoElement || document.visibilityState !== "visible") return;

      frameRequest = videoFrameApi
        ? videoFrameApi.requestVideoFrameCallback(runScanTick)
        : window.requestAnimationFrame(runScanTick);
    }

    function runScanTick() {
      frameRequest = null;
      void scanFrame();
      scheduleNextFrame();
    }

    // Backgrounding the tab stops scanning; returning to it resumes the loop.
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") scheduleNextFrame();
      else cancelScheduledFrame();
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
        videoFrameApi = readVideoFrameCallbackApi(video);
        video.srcObject = stream;
        await video.play();
        scheduleNextFrame();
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

    document.addEventListener("visibilitychange", handleVisibilityChange);
    void start();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      cancelScheduledFrame();
      stopStream();

      if (videoElement) videoElement.srcObject = null;
    };
  }, [duplicateCooldownMs]);

  return { error, supported, videoRef };
}
