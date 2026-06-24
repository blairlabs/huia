import { Muted } from "@/components/primitives";
import { useCameraQrScanner } from "@/hooks/use-camera-qr-scanner";

export function QrScanner({ onScan }: { onScan: (value: string) => void }) {
  const { error, supported, videoRef } = useCameraQrScanner({ onScan });

  if (!supported)
    return <Muted>QR scanning isn't supported in this browser. Use the manual lookup below.</Muted>;

  return (
    <div className="overflow-hidden rounded-lg border bg-black">
      <video ref={videoRef} className="aspect-square w-full object-cover" muted playsInline />
      {error ? <Muted className="p-3">{error}</Muted> : null}
    </div>
  );
}
