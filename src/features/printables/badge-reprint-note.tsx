import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { Text } from "@/components/text";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export type BadgeReprintSummary = NonNullable<
  FunctionReturnType<typeof api.registrations.listForEvent>["rows"][number]["badgeReprint"]
>;

export function BadgeReprintNote({
  summary,
  timeZone,
  className,
}: {
  summary: BadgeReprintSummary;
  timeZone?: string;
  className?: string;
}) {
  return (
    <Text variant="muted" className={cn("text-xs", className)}>
      Badge reprinted {summary.count}×
      {timeZone ? ` · ${formatDateTime(summary.lastReprintedAt, timeZone)}` : ""} by{" "}
      {summary.lastReprintedBy}
    </Text>
  );
}
