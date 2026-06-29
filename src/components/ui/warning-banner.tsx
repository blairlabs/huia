import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Alert02Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/layout";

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
  const [dismissed, setDismissed] = useState(() => {
    if (!storageKey) return false;
    try {
      return localStorage.getItem(storageKey) === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!storageKey) {
      setDismissed(false);
      return;
    }
    try {
      setDismissed(localStorage.getItem(storageKey) === "true");
    } catch {
      // localStorage may throw SecurityError when storage is blocked.
      setDismissed(false);
    }
  }, [storageKey]);

  if (dismissed) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(storageKey!, "true");
    } catch {
      // localStorage may throw SecurityError when storage is blocked.
    }
    setDismissed(true);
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
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
          <span className="sr-only">Dismiss</span>
        </Button>
      )}
    </Row>
  );
}
