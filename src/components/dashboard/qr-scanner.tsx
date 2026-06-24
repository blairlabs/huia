import { useEffect, useRef, useState } from "react";
import { Muted } from "@/components/primitives";

/**
 * Minimal QR scanner using the native BarcodeDetector API (Chrome/Android,
 * recent Safari). Falls back to a message where unsupported — organisers can
 * use the manual lookup instead.
 */
export function QrScanner({ onScan }: { onScan: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastRef = useRef<{ value: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  });

  useEffect(() => {
    const BarcodeDetector = (window as any).BarcodeDetector;
    if (!BarcodeDetector) {
      setSupported(false);
      return;
    }
    let stream: MediaStream | null = null;
    let raf = 0;
    const detector = new BarcodeDetector({ formats: ["qr_code"] });

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        tick();
      } catch (err) {
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          setError("Camera access was denied.");
        }
        // AbortError / other transient errors are ignored — camera may still start
      }
    }

    async function tick() {
      const video = videoRef.current;
      if (video && video.readyState === video.HAVE_ENOUGH_DATA) {
        try {
          const codes = await detector.detect(video);
          if (codes[0]?.rawValue) {
            const value = codes[0].rawValue as string;
            const now = Date.now();
            if (
              !lastRef.current ||
              lastRef.current.value !== value ||
              now - lastRef.current.at > 2500
            ) {
              lastRef.current = { value, at: now };
              onScanRef.current(value);
            }
          }
        } catch {
          // transient detection errors are ignored
        }
      }
      raf = requestAnimationFrame(tick);
    }

    void start();
    return () => {
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (!supported)
    return <Muted>QR scanning isn't supported in this browser. Use the manual lookup below.</Muted>;

  return (
    <div className="overflow-hidden rounded-lg border bg-black">
      <video ref={videoRef} className="aspect-square w-full object-cover" muted playsInline />
      {error ? <Muted className="p-3">{error}</Muted> : null}
    </div>
  );
}
