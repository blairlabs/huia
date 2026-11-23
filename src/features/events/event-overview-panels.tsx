import type { Format } from "@number-flow/react";
import type { FunctionReturnType } from "convex/server";
import { CircleAlertIcon, ExternalLinkIcon } from "lucide-react";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Link } from "@tanstack/react-router";
import { IconText } from "@/components/icon-text";
import { StatCard, StatValue } from "@/components/stat-card";
import { TextLink } from "@/components/text-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Meter } from "@/components/ui/meter";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { formatDateTimeMinute } from "@/lib/format";
import { centsToPrice, CURRENCY_CODE, formatPrice } from "@/shared/money";

const NZD_STAT_FORMAT: Format = { style: "currency", currency: CURRENCY_CODE };

type RefundFailures = FunctionReturnType<typeof api.checkouts.lifecycle.refundFailuresForEvent>;

export function RefundFailuresAlert({
  refunds,
  capped,
  timeZone,
}: RefundFailures & { timeZone: string }) {
  if (refunds.length === 0) return null;

  const isSingle = refunds.length === 1 && !capped;

  return (
    <Alert variant="error">
      <CircleAlertIcon />
      <AlertTitle>
        {isSingle ? "1 refund failed" : `${refunds.length}${capped ? "+" : ""} refunds failed`}
      </AlertTitle>
      <AlertDescription>
        <p>
          {isSingle
            ? "Stripe could not refund this payment. Refund it in Stripe."
            : "Stripe could not refund these payments. Refund each one in Stripe."}
        </p>
        <ul className="flex flex-col divide-y divide-destructive/16">
          {refunds.map((refund) => (
            <li
              key={refund.checkoutId}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0"
            >
              <span className="min-w-0">
                <span className="font-medium text-foreground">{refund.attendeeName}</span>{" "}
                <span className="break-all">{refund.attendeeEmail}</span>
              </span>
              <span className="flex flex-wrap items-baseline gap-x-3 whitespace-nowrap tabular-nums">
                <span>{formatPrice(refund.amountCents)}</span>
                <span>{formatDateTimeMinute(refund.startedAt, timeZone)}</span>
                {refund.stripeUrl ? (
                  <TextLink
                    href={refund.stripeUrl}
                    target="_blank"
                    rel="noreferrer"
                    underline="always"
                    className="text-foreground"
                  >
                    <IconText
                      icon={<ExternalLinkIcon aria-hidden />}
                      iconSide="end"
                      className="gap-1"
                    >
                      Open in Stripe
                    </IconText>
                  </TextLink>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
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

function PaymentFigure({
  label,
  cents,
  capped,
}: {
  label: string;
  cents: number | undefined;
  capped: boolean;
}) {
  return (
    <Stack gap={2} className="py-4 first:pt-0 last:pb-0 sm:px-6 sm:py-0 sm:first:pl-0 sm:last:pr-0">
      <Text variant="muted" className="font-medium">
        {label}
      </Text>
      <StatValue
        value={cents === undefined ? undefined : centsToPrice(cents)}
        format={NZD_STAT_FORMAT}
        suffix={capped ? "+" : undefined}
        loading={cents === undefined}
      />
    </Stack>
  );
}

export function PaymentsCard({
  eventId,
  revenue,
}: {
  eventId: Id<"events">;
  revenue: FunctionReturnType<typeof api.payments.revenueForEvent> | undefined;
}) {
  const capped = revenue?.capped ?? false;

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-4">
        <div className="grid gap-1.5">
          <CardTitle>Payments</CardTitle>
          <CardDescription>Before Stripe fees</CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          render={<Link to="/dashboard/events/$event/payments" params={{ event: eventId }} />}
        >
          View payments
        </Button>
      </CardHeader>
      <CardPanel>
        <div className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <PaymentFigure label="Paid" cents={revenue?.paidCents} capped={capped} />
          <PaymentFigure label="Discounts" cents={revenue?.discountCents} capped={capped} />
        </div>
      </CardPanel>
    </Card>
  );
}
