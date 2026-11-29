import type { ReactNode } from "react";
import { useState, useSyncExternalStore } from "react";
import { TriangleAlertIcon, XIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";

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
    <Alert variant="warning" className={cn("rounded-none border-x-0 border-t-0", className)}>
      <TriangleAlertIcon />
      <AlertDescription className="text-foreground">{children}</AlertDescription>
      {storageKey ? (
        <AlertAction className="max-sm:col-start-3 max-sm:row-start-1 max-sm:-mt-1.5 max-sm:self-start sm:-my-1 sm:row-end-auto">
          <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={dismiss}>
            <XIcon />
          </Button>
        </AlertAction>
      ) : null}
    </Alert>
  );
}
