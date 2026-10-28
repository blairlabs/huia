import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function render() {
      const url = await QRCode.toDataURL(value, { width: size, margin: 1 }).catch(() => null);

      if (active) setDataUrl(url);
    }

    void render();

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl)
    return (
      <div className="animate-pulse rounded-lg bg-muted" style={{ width: size, height: size }} />
    );

  return <img src={dataUrl} alt="QR code" width={size} height={size} className="rounded-lg" />;
}
