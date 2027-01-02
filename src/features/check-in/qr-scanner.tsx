import { Text } from "@/components/text";
import { Card } from "@/components/ui/card";
import { useCameraQrScanner } from "@/features/check-in/use-camera-qr-scanner";
import type { ScanHandler } from "@/features/check-in/use-camera-qr-scanner";

/** Show a live camera preview that calls `onScan` with decoded QR values, or a fallback message when scanning is unsupported. */
export function QrScanner({ onScan }: { onScan: ScanHandler }) {
  const { error, supported, videoRef } = useCameraQrScanner({ onScan });

  if (!supported)
    return (
      <Text variant="muted">
        QR scanning isn't supported in this browser. Use manual lookup instead.
      </Text>
    );

  return (
    <Card className="overflow-hidden">
      <video
        ref={videoRef}
        aria-label="Camera preview for QR code scanning"
        className="aspect-square w-full bg-muted object-cover"
        muted
        playsInline
      />
      {error ? (
        <Text variant="muted" className="p-3">
          {error}
        </Text>
      ) : null}
    </Card>
  );
}
