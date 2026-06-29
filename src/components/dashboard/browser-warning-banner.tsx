import { useEffect, useState } from "react";

import { WarningBanner } from "@/components/ui/warning-banner";

const STORAGE_KEY = "browser-warning-dismissed";

function isUnsupportedBrowser() {
  // Supported: Chromium-based browsers (Chrome, Edge, Opera, Brave, etc.).
  const ua = navigator.userAgent;
  return !/Chrome|Chromium|CriOS|Edg|OPR/.test(ua);
}

export function BrowserWarningBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY) === "true") return;
    setShow(isUnsupportedBrowser());
  }, []);

  if (!show) return null;

  const dismiss = () => {
    localStorage.setItem(STORAGE_KEY, "true");
    setShow(false);
  };

  return (
    <WarningBanner onDismiss={dismiss}>
      This browser isn&rsquo;t supported. Use Chrome for the best experience, or continue at your
      own risk.
    </WarningBanner>
  );
}
