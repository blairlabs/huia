import { MinusIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PeriodComparison } from "@/features/overview/registration-series";

function trendCopy({ current, previous }: PeriodComparison, period: string) {
  if (current === previous) return { direction: "flat", text: "No change" } as const;

  const percent = Math.round(((current - previous) / previous) * 100);

  return {
    direction: percent >= 0 ? "up" : "down",
    text: `${percent >= 0 ? "+" : ""}${percent}% vs previous ${period}`,
  } as const;
}

const icons = { up: TrendingUpIcon, down: TrendingDownIcon, flat: MinusIcon };

const tones = {
  up: "text-success-foreground",
  down: "text-destructive-foreground",
  flat: "text-muted-foreground",
};

export function TrendBadge({
  comparison,
  period,
  className,
}: {
  comparison: PeriodComparison;
  period: string;
  className?: string;
}) {
  const { direction, text } = trendCopy(comparison, period);
  const Icon = icons[direction];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-sm font-medium",
        tones[direction],
        className,
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span className="tabular-nums">{text}</span>
    </span>
  );
}
