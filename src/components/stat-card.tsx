import { Card, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import NumberFlow from "@number-flow/react";
import type { Format } from "@number-flow/react";
import type { ReactNode } from "react";
import { LineSkeleton } from "@/components/line-skeleton";
import { APP_LOCALE } from "@/shared/locale";

/** Card displaying a labelled metric formatted with `NumberFlow` in `APP_LOCALE`, a skeleton while `loading` is `true`, and an optional `footer`. */
export function StatCard({
  label,
  value,
  format,
  suffix,
  loading = false,
  footer,
}: {
  label: string;
  value?: number;
  format?: Format;
  suffix?: string;
  loading?: boolean;
  footer?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardPanel>
        {loading ? (
          <LineSkeleton className="delayed-reveal text-3xl font-semibold tabular-nums w-16" />
        ) : (
          <p className="min-h-[1lh] text-3xl font-semibold tabular-nums">
            {value === undefined ? null : (
              <NumberFlow value={value} format={format} suffix={suffix} locales={APP_LOCALE} />
            )}
          </p>
        )}
        {footer ? <div className="mt-3">{footer}</div> : null}
      </CardPanel>
    </Card>
  );
}
