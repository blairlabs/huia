import { useEffect, useState } from "react";
import { Alert02Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import { Button } from "@/components/ui/button";

const STORAGE_KEY = "browser-warning-dismissed";

function isUnsupportedBrowser() {
  const ua = navigator.userAgent;
  const isFirefox = /Firefox/.test(ua);
  const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR/.test(ua);
  return isFirefox || isSafari;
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
    <div className="flex items-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-900 dark:text-amber-200">
      <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="size-5 shrink-0" />
      <p className="flex-1">
        This browser isn&rsquo;t supported. Use Chrome for the best experience, or continue at your
        own risk.
      </p>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={dismiss}
        className="shrink-0 hover:bg-amber-500/20"
      >
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
        <span className="sr-only">Dismiss</span>
      </Button>
    </div>
  );
}
