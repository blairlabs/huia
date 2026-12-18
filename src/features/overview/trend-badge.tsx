import { MinusIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import { IconText } from "@/components/icon-text";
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

/** Shows the percentage change from a positive `comparison.previous` baseline as a coloured up, down or flat badge; callers should omit it when `previous` is 0. */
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
    <IconText
      icon={<Icon />}
      className={cn(
        "inline-flex gap-1.5 text-sm font-medium tabular-nums",
        tones[direction],
        className,
      )}
    >
      {text}
    </IconText>
  );
}
