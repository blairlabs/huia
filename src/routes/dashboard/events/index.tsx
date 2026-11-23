import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { CalendarIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EventsTable } from "@/features/events/events-table";
import { EventsListSkeleton } from "@/features/events/events-list-skeleton";
import { CreateEventDialog } from "@/features/events/create-event-dialog";
import { useOrg } from "@/lib/use-org";
import { EmptyState } from "@/components/empty-state";

export const Route = createFileRoute("/dashboard/events/")({
  component: EventsList,
});

function EventsList() {
  const { org, can } = useOrg();
  const canManageEvents = can("events:manage");
  const openToCheckIn = !can("analytics:read");

  const { data: events } = useQuery(
    convexQuery(api.events.queries.listForOrg, org ? { orgId: org._id } : "skip"),
  );

  const isLoading = org === undefined || events === undefined;
  const isNotFound = org === null;

  if (isLoading) return <EventsListSkeleton showAction={org === undefined || canManageEvents} />;

  if (isNotFound) throw notFound();

  const hasEvents = events.rows.length > 0;

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Text variant="title">Events</Text>
        {canManageEvents ? <CreateEventDialog /> : null}
      </Row>

      {hasEvents ? (
        <EventsTable events={events.rows} timeZone={org.timeZone} openToCheckIn={openToCheckIn} />
      ) : (
        <EmptyState
          bordered
          icon={CalendarIcon}
          title="No events yet"
          description={
            canManageEvents
              ? "Create your first event to get started."
              : "Published events will appear here when they are ready for check-in."
          }
          action={canManageEvents ? <CreateEventDialog compact /> : undefined}
        />
      )}
    </Stack>
  );
}
