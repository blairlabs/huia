import { useEffect, useReducer, useRef } from "react";
import {
  cameraFailureForName,
  scannerError,
  scannerReducer,
  scannerSupported,
  initialScannerState,
} from "@/features/check-in/scanner-state";
import type { QrWorkerResponse } from "@/features/check-in/qr-decoder.worker";

type QrDetector = {
  detect: (source: HTMLVideoElement) => Promise<string | null>;
  dispose: () => void;
};

type VideoFrameCallbackApi = {
  requestVideoFrameCallback: (callback: () => void) => number;
  cancelVideoFrameCallback: (handle: number) => void;
};

type UseCameraQrScannerOptions = {
  onScan: (value: string) => void;
  duplicateCooldownMs?: number;
};

const MAX_SCAN_SIZE = 1280;
const SCAN_INTERVAL_MS = 33;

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

type ScanSize = {
  width: number;
  height: number;
};

function getScanSize(source: HTMLVideoElement): ScanSize | null {
  const sourceWidth = source.videoWidth;
  const sourceHeight = source.videoHeight;

  if (!sourceWidth || !sourceHeight) return null;

  const scale = Math.min(1, MAX_SCAN_SIZE / Math.max(sourceWidth, sourceHeight));

  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

function resizeCanvas(canvas: HTMLCanvasElement, { width, height }: ScanSize) {
  if (canvas.width !== width) canvas.width = width;

  if (canvas.height !== height) canvas.height = height;
}

type PendingScan = {
  resolve: (value: string | null) => void;
  reject: (reason: Error) => void;
};

function createWorkerQrDetector(onFailure: () => void): QrDetector | null {
  if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") return null;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) return null;

  let worker: Worker;

  try {
    worker = new Worker(new URL("./qr-decoder.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }

  let nextScanId = 0;
  let decoderFailed = false;
  const pendingScans = new Map<number, PendingScan>();

  function rejectPendingScans(reason: Error) {
    const scans = [...pendingScans.values()];
    pendingScans.clear();

    for (const scan of scans) scan.reject(reason);
  }

  function failDecoder() {
    if (decoderFailed) return;

    decoderFailed = true;
    rejectPendingScans(new Error("QR decoder worker failed"));
    onFailure();
  }

  worker.addEventListener("message", (event: MessageEvent<QrWorkerResponse>) => {
    if (event.data.type === "decoder-error") {
      failDecoder();

      return;
    }

    const scan = pendingScans.get(event.data.id);

    if (!scan) return;

    pendingScans.delete(event.data.id);
    scan.resolve(event.data.value);
  });

  worker.addEventListener("error", failDecoder);

  return {
    detect(source) {
      if (decoderFailed) return Promise.reject(new Error("QR decoder worker failed"));

      const size = getScanSize(source);

      if (!size) return Promise.resolve(null);

      resizeCanvas(canvas, size);
      context.drawImage(source, 0, 0, size.width, size.height);

      const imageData = context.getImageData(0, 0, size.width, size.height);
      const buffer = imageData.data.buffer;
      const id = nextScanId;
      nextScanId += 1;

      return new Promise((resolve, reject) => {
        pendingScans.set(id, { resolve, reject });

        try {
          worker.postMessage({ id, width: size.width, height: size.height, buffer }, [buffer]);
        } catch {
          pendingScans.delete(id);
          reject(new Error("QR decoder worker rejected a frame"));
          failDecoder();
        }
      });
    },
    dispose() {
      worker.terminate();
      rejectPendingScans(new Error("QR decoder worker stopped"));
    },
  };
}

export function useCameraQrScanner({
  onScan,
  duplicateCooldownMs = 2500,
}: UseCameraQrScannerOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, dispatch] = useReducer(scannerReducer, initialScannerState());
  const lastScanRef = useRef<{ value: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (!navigator.mediaDevices?.getUserMedia) {
      dispatch({ type: "camera-unsupported" });

      return;
    }

    let stream: MediaStream | null = null;
    let videoElement: HTMLVideoElement | null = null;
    let videoFrameApi: VideoFrameCallbackApi | null = null;
    let frameRequest: number | null = null;
    let cancelled = false;
    let scanning = false;
    let lastScanAt = 0;

    const detector = createWorkerQrDetector(() => {
      if (cancelled) return;

      cancelled = true;
      cancelScheduledFrame();
      stopStream();
      dispatch({ type: "decoder-failed" });
    });

    if (!detector) {
      dispatch({ type: "camera-unsupported" });

      return;
    }

    const activeDetector = detector;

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

      if (now - lastScanAt < SCAN_INTERVAL_MS) return;
      lastScanAt = now;

      scanning = true;
      const scanCallback = onScanRef.current;

      try {
        const value = await activeDetector.detect(video);

        if (!cancelled && value && shouldEmitScan(value)) scanCallback(value);
      } catch {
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

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") scheduleNextFrame();
      else cancelScheduledFrame();
    }

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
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

        if (cancelled) return;

        dispatch({ type: "stream-started" });
        scheduleNextFrame();
      } catch (err) {
        stopStream();

        if (cancelled) return;

        const name = err instanceof DOMException ? err.name : "";
        dispatch({ type: "camera-failed", failure: cameraFailureForName(name) });
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    void start();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      cancelScheduledFrame();
      detector.dispose();
      stopStream();

      if (videoElement) videoElement.srcObject = null;
    };
  }, [duplicateCooldownMs]);

  return { error: scannerError(state), supported: scannerSupported(state), videoRef };
}
