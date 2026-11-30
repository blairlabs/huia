import { useEffect, useReducer, useRef } from "react";
import { createQrDetector, type QrDetector } from "@/features/check-in/qr-decoder";
import {
  cameraFailureForName,
  scannerError,
  scannerReducer,
  scannerSupported,
  initialScannerState,
} from "@/features/check-in/scanner-state";

type VideoFrameCallbackApi = {
  requestVideoFrameCallback: (callback: () => void) => number;
  cancelVideoFrameCallback: (handle: number) => void;
};

type UseCameraQrScannerOptions = {
  onScan: (value: string) => void;
  duplicateCooldownMs?: number;
};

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
    let detector: QrDetector | null = null;
    let cancelled = false;
    let scanning = false;
    let lostDetector = false;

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
      const activeDetector = detector;

      if (
        !activeDetector ||
        !video ||
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        scanning
      )
        return;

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

    async function attachDetector() {
      const created = await createQrDetector({
        skipWorker: lostDetector,
        onLost: () => {
          lostDetector = true;

          if (!cancelled) void attachDetector();
        },
      });

      if (cancelled) {
        created?.close();

        return;
      }

      if (!created) {
        stopStream();
        dispatch({ type: "camera-unsupported" });

        return;
      }

      const previous = detector;
      detector = created;
      previous?.close();
    }

    void attachDetector();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      cancelScheduledFrame();
      stopStream();
      detector?.close();

      if (videoElement) videoElement.srcObject = null;
    };
  }, [duplicateCooldownMs]);

  return { error: scannerError(state), supported: scannerSupported(state), videoRef };
}
