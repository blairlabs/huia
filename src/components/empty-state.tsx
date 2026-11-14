import { Text } from "@/components/text";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  bordered = false,
  className,
}: {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  bordered?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-3 text-balance px-6 py-9 text-center",
        bordered && "rounded-xl border bg-card",
        className,
      )}
      data-slot="empty-state"
    >
      <div
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-lg border bg-background text-muted-foreground"
      >
        <Icon className="size-4.5" />
      </div>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-sm font-medium">{title}</p>
        {description ? <Text variant="caption">{description}</Text> : null}
      </div>
      {action}
    </div>
  );
}
