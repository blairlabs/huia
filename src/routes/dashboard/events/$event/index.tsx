import { Meter } from "@/components/ui/meter";
import { CircleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { StatCard } from "@/components/stat-card";
import { EventOverviewActions } from "@/features/events/event-overview-actions";
import { EventOverviewSkeleton } from "@/features/events/event-overview-skeleton";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { env } from "@/lib/env";
import { isPublicEventStatus } from "@/shared/event-status";
import { eventStatusBadgeVariant, eventStatusLabel } from "@/features/events/event-status";

export const Route = createFileRoute("/dashboard/events/$event/")({
  component: EventOverview,
});

function EventOverview() {
  const { org, isAdmin } = useOrg();
  const { eventId, event } = useEvent();
  const { data: stats } = useQuery(convexQuery(api.analytics.forEvent, { eventId }));

  const { data: refunds } = useQuery(
    convexQuery(api.checkouts.lifecycle.refundFailuresForEvent, { eventId }),
  );

  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventOverviewSkeleton />;

  if (isNotFound) throw notFound();

  const publicUrl = `${env.VITE_APP_URL}/events/${event.slug}`;
  const isPublic = isPublicEventStatus(event.status);
  const isStatsLoading = stats === undefined;

  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <Stack gap={1}>
          <Text variant="title">{event.name}</Text>
          <Badge variant={eventStatusBadgeVariant(event.status)} className="w-fit">
            {eventStatusLabel(event.status)}
          </Badge>
        </Stack>
        <EventOverviewActions
          eventId={eventId}
          eventName={event.name}
          publicUrl={publicUrl}
          status={event.status}
          isPublic={isPublic}
          isAdmin={isAdmin}
        />
      </Row>

      {refunds && refunds.count > 0 ? (
        <Alert variant="error">
          <CircleAlertIcon />
          <AlertTitle>
            {refunds.count === 1 && !refunds.capped
              ? "1 refund for a full event failed"
              : `${refunds.count}${refunds.capped ? "+" : ""} refunds for a full event failed`}
          </AlertTitle>
          <AlertDescription>
            {refunds.count === 1 && !refunds.capped
              ? "Refund it in Stripe."
              : "Refund them in Stripe."}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Registrations"
          value={
            event.capacity > 0
              ? stats
                ? `${stats.registrations} / ${event.capacity}`
                : undefined
              : stats?.registrations
          }
          loading={isStatsLoading}
          footer={
            event.capacity > 0 && stats ? (
              <Meter
                aria-label="Registrations against capacity"
                getAriaValueText={() => `${stats.registrations} of ${event.capacity} places taken`}
                value={Math.min(stats.registrations, event.capacity)}
                max={event.capacity}
              />
            ) : null
          }
        />
        <StatCard label="Checked in" value={stats?.checkedIn} loading={isStatsLoading} />
        <StatCard
          label="Attendance"
          value={stats ? `${Math.round(stats.attendanceRate * 100)}%` : undefined}
          loading={isStatsLoading}
        />
      </div>
    </Stack>
  );
}
