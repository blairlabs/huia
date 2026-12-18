import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { ArrowRightIcon, CalendarIcon, EyeIcon } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { Row, Stack } from "@/components/layout";
import { ContentPage } from "@/components/content-page";
import { IconText } from "@/components/icon-text";
import { PageLoading } from "@/components/page-loading";
import { Text } from "@/components/text";
import { env } from "@/lib/env";
import { useToday } from "@/features/organization/use-today";
import { EventsTable } from "@/features/events/events-table";
import { OverviewHero, OverviewHeroEmpty } from "@/features/overview/overview-hero";
import { nextUpEvent } from "@/features/overview/overview-events";
import { fillRegistrationDays } from "@/features/overview/registration-series";

/** Renders the dashboard overview for the organisation, loading its working set and daily registrations before showing the hero and Events table. */
export function OverviewPage({
  org,
}: {
  org: { _id: Id<"organizations">; name: string; timeZone: string };
}) {
  const today = useToday(org.timeZone);

  const { data: workingSet } = useQuery(convexQuery(api.events.queries.workingSetForOrg, {}));

  const { data: dailyRows } = useQuery({
    ...convexQuery(api.analytics.dailyRegistrationsForOrg, { today }),
    placeholderData: keepPreviousData,
  });

  if (!workingSet || !dailyRows) return <PageLoading label="Loading overview" />;

  const { events, hasEvents } = workingSet;

  return (
    <ContentPage
      title={org.name}
      action={
        <Button
          variant="outline"
          render={<Link to={env.VITE_APP_URL} target="_blank" rel="noreferrer" />}
        >
          <EyeIcon />
          View public page
        </Button>
      }
    >
      {hasEvents ? (
        <OverviewHero
          days={fillRegistrationDays(dailyRows, today)}
          nextUp={nextUpEvent(events)}
          timeZone={org.timeZone}
        />
      ) : (
        <OverviewHeroEmpty />
      )}

      {hasEvents ? (
        <Stack gap={3}>
          <Row className="justify-between">
            <Text variant="subheading">Events</Text>
            <Link
              to="/dashboard/events"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              <IconText
                icon={<ArrowRightIcon className="size-3.5" />}
                iconSide="end"
                className="gap-1"
              >
                All events
              </IconText>
            </Link>
          </Row>
          {events.length > 0 ? (
            <EventsTable events={events} timeZone={org.timeZone} />
          ) : (
            <EmptyState
              bordered
              icon={CalendarIcon}
              title="No active events"
              description="Current, upcoming, and draft events will appear here."
            />
          )}
        </Stack>
      ) : null}
    </ContentPage>
  );
}
