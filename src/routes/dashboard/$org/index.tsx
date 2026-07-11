import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ViewIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { StatCard } from "@/components/dashboard/stat-card";
import { DashboardContentSkeleton, EventRowsSkeleton } from "@/components/dashboard/skeletons";
import { env } from "@/lib/env";
import { formatEventDates } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/")({ component: OrgOverview });

function OrgOverview() {
  const { org } = useOrg();
  const stats = useQuery(api.analytics.forOrg, org ? { orgId: org._id } : "skip");
  const workingSet = useQuery(api.events.workingSetForOrg, org ? { orgId: org._id } : "skip");
  const navigate = useNavigate();

  const isLoading = org === undefined;
  const isNotFound = org === null;
  const isStatsLoading = stats === undefined;
  const isWorkingSetLoading = workingSet === undefined;

  if (isLoading) return <DashboardContentSkeleton />;
  if (isNotFound) throw notFound();

  const publicUrl = `${env.VITE_APP_URL}/${org.slug}`;
  const hasWorkingSet = (workingSet?.length ?? 0) > 0;

  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <Text variant="title">{org.name}</Text>
        <a
          href={publicUrl}
          target="_blank"
          rel="noreferrer"
          className={cn(buttonVariants({ size: "lg" }))}
        >
          <HugeiconsIcon icon={ViewIcon} size={16} />
          View public page
        </a>
      </Row>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Events" value={stats?.events} loading={isStatsLoading} />
        <StatCard label="Published" value={stats?.publishedEvents} loading={isStatsLoading} />
        <StatCard
          label="Registrations"
          value={stats?.totalRegistrations}
          loading={isStatsLoading}
        />
        <StatCard label="Checked in" value={stats?.totalCheckedIn} loading={isStatsLoading} />
      </div>

      <Stack gap={3}>
        <Text variant="title">Events</Text>

        {isWorkingSetLoading ? (
          <EventRowsSkeleton />
        ) : hasWorkingSet ? (
          <Stack gap={2}>
            {workingSet.map((event) => {
              const isPublished = event.status === "published";

              return (
                <Card
                  key={event._id}
                  className="cursor-pointer py-0 transition-colors hover:bg-muted/50"
                  onClick={async () =>
                    await navigate({
                      to: "/dashboard/$org/events/$event",
                      params: { org: org.slug, event: event._id },
                    })
                  }
                >
                  <CardContent className="flex items-center justify-between py-4">
                    <Stack gap={1}>
                      <span className="font-medium">{event.name}</span>
                      <Text variant="muted">
                        {formatEventDates(event.startDate, event.endDate)}
                      </Text>
                    </Stack>
                    <Badge variant={isPublished ? "default" : "secondary"}>{event.status}</Badge>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No active events</EmptyTitle>
              <EmptyDescription>
                Current, upcoming, and draft events will appear here. Create and manage events on
                the Events page.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Stack>
    </Stack>
  );
}
