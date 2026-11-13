import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { CalendarIcon, PlusIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EventListRow } from "@/features/events/event-list-row";
import { EventsListSkeleton } from "@/features/events/events-list-skeleton";
import { eventNameSchema } from "@/shared/events";
import { SingleFieldDialog } from "@/features/events/single-field-dialog";
import { useOrg } from "@/lib/use-org";
import { EmptyState } from "@/components/empty-state";

export const Route = createFileRoute("/dashboard/events/")({
  component: EventsList,
});

function EventsList() {
  const { org, isAdmin } = useOrg();

  const { data: events } = useQuery(
    convexQuery(api.events.listForOrg, org ? { orgId: org._id } : "skip"),
  );

  const isLoading = org === undefined || events === undefined;
  const isNotFound = org === null;

  if (isLoading) return <EventsListSkeleton showAction={org === undefined || isAdmin} />;

  if (isNotFound) throw notFound();

  const hasEvents = events.rows.length > 0;

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Text variant="title">Events</Text>
        {isAdmin ? <CreateEventDialog /> : null}
      </Row>

      {hasEvents ? (
        <Stack gap={2}>
          {events.rows.map((event) => (
            <EventListRow
              key={event._id}
              name={event.name}
              meta={`/events/${event.slug}`}
              status={event.status}
              eventId={event._id}
            />
          ))}
        </Stack>
      ) : (
        <EmptyState
          bordered
          icon={CalendarIcon}
          title="No events yet"
          description="Create your first event to get started."
          action={isAdmin ? <CreateEventDialog compact /> : undefined}
        />
      )}
    </Stack>
  );
}

function CreateEventDialog({ compact = false }: { compact?: boolean }) {
  const create = useMutation(api.events.create);
  const navigate = useNavigate();

  return (
    <SingleFieldDialog
      trigger={
        <Button size={compact ? "sm" : "default"} variant={compact ? "outline" : "default"}>
          <PlusIcon size={16} />
          New event
        </Button>
      }
      title="Create event"
      description="You can edit all the details after creating it."
      fieldId="event-name"
      fieldLabel="Event name"
      inputProps={{ placeholder: "Annual Conference 2026" }}
      submitLabel="Create"
      pendingLabel="Creating…"
      errorMessage="Could not create event"
      schema={eventNameSchema}
      onSubmit={async (name) => {
        const eventId = await create({ name });
        await navigate({
          to: "/dashboard/events/$event",
          params: { event: eventId },
        });
      }}
    />
  );
}
