import { useSyncExternalStore } from "react";

import { WarningBanner } from "@/components/ui/warning-banner";

function isUnsupportedBrowser() {
  const ua = navigator.userAgent;

  return !/Chrome|Chromium|CriOS|Edg|OPR/.test(ua);
}

function subscribeToNothing(): () => void {
  return () => {};
}

export function BrowserWarningBanner() {
  const unsupported = useSyncExternalStore(subscribeToNothing, isUnsupportedBrowser, () => false);

  if (!unsupported) return null;

  return (
    <WarningBanner storageKey="browser-warning-dismissed">
      This browser isn&rsquo;t supported. Use Chrome for the best experience, or continue at your
      own risk.
    </WarningBanner>
  );
}
