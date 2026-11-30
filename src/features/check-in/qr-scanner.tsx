import { Text } from "@/components/text";
import { Card } from "@/components/ui/card";
import { useCameraQrScanner } from "@/features/check-in/use-camera-qr-scanner";

export function QrScanner({ onScan }: { onScan: (value: string) => void }) {
  const { error, supported, videoRef } = useCameraQrScanner({ onScan });

  if (!supported)
    return (
      <Text variant="muted">
        QR scanning isn't supported in this browser. Use the manual lookup below.
      </Text>
    );

  return (
    <Card className="p-2">
      <div className="overflow-hidden rounded-lg border bg-black shadow-xs/5">
        <video
          ref={videoRef}
          aria-label="Camera preview for QR code scanning"
          className="aspect-square w-full object-cover"
          muted
          playsInline
        />
      </div>
      {error ? (
        <Text variant="muted" className="px-2 pt-2 pb-1">
          {error}
        </Text>
      ) : null}
    </Card>
  );
}
