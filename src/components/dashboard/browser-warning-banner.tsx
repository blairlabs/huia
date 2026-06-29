import { useEffect, useState } from "react";

import { WarningBanner } from "@/components/ui/warning-banner";

function isUnsupportedBrowser() {
  // Supported: Chromium-based browsers (Chrome, Edge, Opera, Brave, etc.).
  const ua = navigator.userAgent;
  return !/Chrome|Chromium|CriOS|Edg|OPR/.test(ua);
}

export function BrowserWarningBanner() {
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    setUnsupported(isUnsupportedBrowser());
  }, []);

  if (!unsupported) return null;

  return (
    <WarningBanner storageKey="browser-warning-dismissed">
      This browser isn&rsquo;t supported. Use Chrome for the best experience, or continue at your
      own risk.
    </WarningBanner>
  );
}
