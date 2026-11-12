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
    return false;
  }
}

export function WarningBanner({
  children,
  storageKey,
  className,
}: {
  children: ReactNode;
  storageKey?: string;
  className?: string;
}) {
  const storedDismissed = useSyncExternalStore(
    subscribeToDismissal,
    () => readDismissed(storageKey),
    () => false,
  );

  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const dismissed = storedDismissed || (storageKey !== undefined && dismissedKey === storageKey);

  if (dismissed) return null;

  const dismiss = () => {
    if (!storageKey) return;
    setDismissedKey(storageKey);

    try {
      localStorage.setItem(storageKey, "true");
    } catch {}

    notifyDismissal();
  };

  return (
    <Row
      gap={3}
      role="alert"
      className={cn(
        "border-b border-warning/32 bg-warning/8 px-4 py-2 text-sm text-warning-foreground",
        className,
      )}
    >
      <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="size-4 shrink-0 text-warning" />
      <p className="flex-1">{children}</p>
      {storageKey && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={dismiss}
          className="shrink-0 text-warning-foreground hover:bg-warning/16"
        >
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
          <span className="sr-only">Dismiss</span>
        </Button>
      )}
    </Row>
  );
}
