import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { StatCard } from "@/components/dashboard/stat-card";
import { EventOverviewActions } from "@/components/dashboard/event-overview-actions";
import { EventOverviewSkeleton } from "@/components/dashboard/skeletons";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { env } from "@/lib/env";
import { eventStatusBadgeVariant, eventStatusLabel, isPublicEventStatus } from "@/lib/event-status";

export const Route = createFileRoute("/dashboard/$org/events/$event/")({
  component: EventOverview,
});

function EventOverview() {
  const { org, isOwner } = useOrg();
  const { eventId, event } = useEvent();
  const stats = useQuery(api.analytics.forEvent, { eventId });
  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <EventOverviewSkeleton />;
  if (isNotFound) throw notFound();

  const publicUrl = `${env.VITE_APP_URL}/${org.slug}/${event.slug}`;
  const isPublic = isPublicEventStatus(event.status);
  const isStatsLoading = stats === undefined;

  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <Stack gap={1}>
          <Text variant="title">{event.name}</Text>
          <Badge
            variant={eventStatusBadgeVariant(event.status, event.registrationOpen)}
            className="w-fit"
          >
            {eventStatusLabel(event.status, event.registrationOpen)}
          </Badge>
        </Stack>
        <EventOverviewActions
          eventId={eventId}
          publicUrl={publicUrl}
          status={event.status}
          isPublic={isPublic}
          isOwner={isOwner}
        />
      </Row>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Registrations" value={stats?.registrations} loading={isStatsLoading} />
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
