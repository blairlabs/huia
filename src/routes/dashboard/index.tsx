import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { CalendarIcon, EyeIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EventListRow } from "@/features/events/event-list-row";
import { StatCard } from "@/components/stat-card";
import { DashboardContentSkeleton } from "@/components/skeletons/dashboard-content-skeleton";
import { EventRowsSkeleton } from "@/components/skeletons/skeleton-parts";
import { env } from "@/lib/env";
import { formatEventDates } from "@/lib/format";
import { useOrg } from "@/lib/use-org";
import { EmptyState } from "@/components/empty-state";

export const Route = createFileRoute("/dashboard/")({ component: OrgOverview });

function OrgOverview() {
  const { org } = useOrg();

  const { data: stats } = useQuery(
    convexQuery(api.analytics.forOrg, org ? { orgId: org._id } : "skip"),
  );

  const { data: workingSet } = useQuery(
    convexQuery(api.events.workingSetForOrg, org ? { orgId: org._id } : "skip"),
  );

  const isLoading = org === undefined;
  const isNotFound = org === null;
  const isStatsLoading = stats === undefined;
  const isWorkingSetLoading = workingSet === undefined;
  const statSuffix = stats?.capped ? "+" : undefined;

  if (isLoading) return <DashboardContentSkeleton />;

  if (isNotFound) throw notFound();

  const hasWorkingSet = (workingSet?.length ?? 0) > 0;

  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <Text variant="title">{org.name}</Text>
        <Button render={<Link to={env.VITE_APP_URL} target="_blank" rel="noreferrer" />}>
          <EyeIcon size={16} />
          View public page
        </Button>
      </Row>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Events"
          value={stats?.events}
          suffix={statSuffix}
          loading={isStatsLoading}
        />
        <StatCard
          label="Public"
          value={stats?.publicEvents}
          suffix={statSuffix}
          loading={isStatsLoading}
        />
        <StatCard
          label="Registrations"
          value={stats?.totalRegistrations}
          suffix={statSuffix}
          loading={isStatsLoading}
        />
        <StatCard
          label="Checked in"
          value={stats?.totalCheckedIn}
          suffix={statSuffix}
          loading={isStatsLoading}
        />
      </div>

      <Stack gap={3}>
        <Text variant="title">Events</Text>

        {isWorkingSetLoading ? (
          <EventRowsSkeleton />
        ) : hasWorkingSet ? (
          <Stack gap={2}>
            {workingSet.map((event) => (
              <EventListRow
                key={event._id}
                name={event.name}
                meta={formatEventDates(event)}
                status={event.status}
                eventId={event._id}
              />
            ))}
          </Stack>
        ) : (
          <EmptyState
            bordered
            icon={CalendarIcon}
            title="No active events"
            description="Current, upcoming, and draft events will appear here."
            action={
              <Button size="sm" variant="outline" render={<Link to="/dashboard/events" />}>
                Go to Events
              </Button>
            }
          />
        )}
      </Stack>
    </Stack>
  );
}
