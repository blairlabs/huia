import { Card, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import NumberFlow, { type Format } from "@number-flow/react";
import type { ReactNode } from "react";
import { LineSkeleton } from "@/components/line-skeleton";
import { APP_LOCALE } from "@/shared/locale";

export function StatValue({
  value,
  format,
  suffix,
  loading = false,
}: {
  value?: number;
  format?: Format;
  suffix?: string;
  loading?: boolean;
}) {
  if (loading) return <LineSkeleton className="text-3xl font-semibold tabular-nums w-16" />;

  return (
    <p className="text-3xl font-semibold tabular-nums">
      {value === undefined ? null : (
        <NumberFlow value={value} format={format} suffix={suffix} locales={APP_LOCALE} />
      )}
    </p>
  );
}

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
        <StatValue value={value} format={format} suffix={suffix} loading={loading} />
        {footer ? <div className="mt-3">{footer}</div> : null}
      </CardPanel>
    </Card>
  );
}
