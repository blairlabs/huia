import type { ReactNode } from "react";
import { useState, useSyncExternalStore } from "react";
import { Alert02Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/layout";

const dismissalListeners = new Set<() => void>();

function subscribeToDismissal(onChange: () => void): () => void {
  dismissalListeners.add(onChange);
  window.addEventListener("storage", onChange);

  return () => {
    dismissalListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function notifyDismissal(): void {
  for (const listener of dismissalListeners) listener();
}

function readDismissed(storageKey: string | undefined): boolean {
  if (!storageKey) return false;

  try {
    return localStorage.getItem(storageKey) === "true";
  } catch {
    // localStorage may throw SecurityError when storage is blocked.
    return false;
  }
}

export function WarningBanner({
  children,
  storageKey,
  className,
}: {
  children: ReactNode;
  /** When set, the banner is dismissable and the dismissal persists in localStorage. */
  storageKey?: string;
  className?: string;
}) {
  // localStorage is a browser-only external store: the server snapshot is
  // "not dismissed", and React re-reads it after hydration without an effect.
  const storedDismissed = useSyncExternalStore(
    subscribeToDismissal,
    () => readDismissed(storageKey),
    () => false,
  );

  // Dismissing must hide the banner even when the browser blocks storage.
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const dismissed = storedDismissed || (storageKey !== undefined && dismissedKey === storageKey);

  if (dismissed) return null;

  const dismiss = () => {
    if (!storageKey) return;
    setDismissedKey(storageKey);

    try {
      localStorage.setItem(storageKey, "true");
    } catch {
      // localStorage may throw SecurityError when storage is blocked. The
      // session fallback above still hides the banner.
    }

    notifyDismissal();
  };

  return (
    <Row
      gap={3}
      role="alert"
      className={cn(
        "border-b border-amber-300 bg-amber-100 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50",
        className,
      )}
    >
      <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="size-5 shrink-0" />
      <p className="flex-1">{children}</p>
      {storageKey && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={dismiss}
          className="shrink-0 hover:bg-amber-100 dark:hover:bg-amber-900"
        >
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} className="size-4" />
          <span className="sr-only">Dismiss</span>
        </Button>
      )}
    </Row>
  );
}
