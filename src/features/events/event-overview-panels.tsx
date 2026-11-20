import type { FunctionReturnType } from "convex/server";
import { CircleAlertIcon } from "lucide-react";
import type { api } from "@/convex/_generated/api";
import { StatCard } from "@/components/stat-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Meter } from "@/components/ui/meter";

export function RefundFailuresAlert({ count, capped }: { count: number; capped: boolean }) {
  if (count === 0) return null;

  const isSingle = count === 1 && !capped;

  return (
    <Alert variant="error">
      <CircleAlertIcon />
      <AlertTitle>
        {isSingle
          ? "1 refund for a full event failed"
          : `${count}${capped ? "+" : ""} refunds for a full event failed`}
      </AlertTitle>
      <AlertDescription>
        {isSingle ? "Refund it in Stripe." : "Refund them in Stripe."}
      </AlertDescription>
    </Alert>
  );
}

export function EventStats({
  stats,
  capacity,
}: {
  stats: FunctionReturnType<typeof api.analytics.forEvent> | undefined;
  capacity: number;
}) {
  const isStatsLoading = stats === undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard
        label="Registrations"
        value={stats?.registrations}
        suffix={capacity > 0 ? ` / ${capacity}` : undefined}
        loading={isStatsLoading}
        footer={
          capacity > 0 && stats ? (
            <Meter
              aria-label="Registrations against capacity"
              getAriaValueText={() => `${stats.registrations} of ${capacity} places taken`}
              value={Math.min(stats.registrations, capacity)}
              max={capacity}
            />
          ) : null
        }
      />
      <StatCard label="Checked in" value={stats?.checkedIn} loading={isStatsLoading} />
      <StatCard
        label="Attendance"
        value={stats?.attendanceRate}
        format={{ style: "percent", maximumFractionDigits: 0 }}
        loading={isStatsLoading}
      />
    </div>
  );
}
