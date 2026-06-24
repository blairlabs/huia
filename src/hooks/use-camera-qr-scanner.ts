import { useEffect, useRef, useState } from "react";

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

type UseCameraQrScannerOptions = {
  onScan: (value: string) => void;
  duplicateCooldownMs?: number;
};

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

    const Detector = window.BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setSupported(false);
      return;
    }

    let detector: BarcodeDetectorInstance;
    try {
      detector = new Detector({ formats: ["qr_code"] });
    } catch {
      setSupported(false);
      return;
    }

    let stream: MediaStream | null = null;
    let videoElement: HTMLVideoElement | null = null;
    let raf = 0;
    let cancelled = false;
    let scanning = false;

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

      scanning = true;
      try {
        const [code] = await detector.detect(video);
        const value = code?.rawValue;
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
