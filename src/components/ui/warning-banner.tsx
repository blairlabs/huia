import type { ReactNode } from "react";
import { Alert02Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/layout";

export function WarningBanner({
  children,
  onDismiss,
  className,
}: {
  children: ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  return (
    <Row
      gap={3}
      role="alert"
      className={cn(
        "border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50",
        className,
      )}
    >
      <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="size-5 shrink-0" />
      <p className="flex-1">{children}</p>
      {onDismiss && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onDismiss}
          className="shrink-0 hover:bg-amber-100 dark:hover:bg-amber-900"
        >
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
          <span className="sr-only">Dismiss</span>
        </Button>
      )}
    </Row>
  );
}
