import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Row, Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { Text } from "@/components/text";
import { EventOverviewActions } from "@/features/events/event-overview-actions";
import { EventStats, RefundFailuresAlert } from "@/features/events/event-overview-panels";
import { RouteErrorScreen } from "@/components/route-error";
import { eventByIdQuery, organisationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/lib/ids";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { env } from "@/lib/env";
import { isPublicEventStatus } from "@/shared/event-status";
import { eventStatusBadgeVariant, eventStatusLabel } from "@/features/events/event-status";

export const Route = createFileRoute("/dashboard/events/$event/")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query, stop }) => {
        const eventId = asId<"events">(args.params.event);

        const [doc] = await Promise.all([
          query(eventByIdQuery(eventId)),
          query(organisationQuery()),
          query(convexQuery(api.analytics.forEvent, { eventId })),
          query(convexQuery(api.checkouts.lifecycle.refundFailuresForEvent, { eventId })),
        ]);

        if (doc && doc.ticketPriceCents > 0 && !stop.aborted) {
          await query(convexQuery(api.payments.revenueForEvent, { eventId }));
        }
      }),
  },
  errorComponent: RouteErrorScreen,
  component: EventOverview,
});

function EventOverview() {
  const { org, isAdmin } = useOrg();
  const { eventId, event } = useEvent();
  const { data: stats } = useQuery(convexQuery(api.analytics.forEvent, { eventId }));

  const { data: revenue } = useQuery(
    convexQuery(
      api.payments.revenueForEvent,
      event && event.ticketPriceCents > 0 ? { eventId } : "skip",
    ),
  );

  const { data: refunds } = useQuery(
    convexQuery(api.checkouts.lifecycle.refundFailuresForEvent, { eventId }),
  );

  const isLoading = event === undefined || org === undefined;
  const isNotFound = !event || !org;

  if (isLoading) return <PageLoading label="Loading event overview" />;

  if (isNotFound) throw notFound();

  const publicUrl = `${env.VITE_APP_URL}/events/${event.slug}`;
  const isPublic = isPublicEventStatus(event.status);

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
          isPublic={isPublic}
          isAdmin={isAdmin}
        />
      </Row>

      {refunds ? <RefundFailuresAlert {...refunds} timeZone={org.timeZone} /> : null}

      <EventStats
        stats={stats}
        capacity={event.capacity}
        showRevenue={event.ticketPriceCents > 0}
        revenue={revenue}
      />
    </Stack>
  );
}
