import { Card, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReactNode } from "react";
import { LineSkeleton } from "@/components/line-skeleton";

export function StatCard({
  label,
  value,
  loading = false,
  footer,
}: {
  label: string;
  value?: string | number;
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
          <LineSkeleton className="text-3xl font-semibold tabular-nums w-16" />
        ) : (
          <p className="text-3xl font-semibold tabular-nums">{value}</p>
        )}
        {footer ? <div className="mt-3">{footer}</div> : null}
      </CardPanel>
    </Card>
  );
}
