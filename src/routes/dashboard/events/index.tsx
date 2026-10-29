import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EventListRow } from "@/components/dashboard/event-list-row";
import { EventsListSkeleton } from "@/components/dashboard/skeletons/events-list-skeleton";
import { SingleFieldDialog } from "@/components/dashboard/single-field-dialog";
import { useOrg } from "@/lib/use-org";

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
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No events yet</EmptyTitle>
            <EmptyDescription>Create your first event to get started.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </Stack>
  );
}

function CreateEventDialog() {
  const create = useMutation(api.events.create);
  const navigate = useNavigate();

  return (
    <SingleFieldDialog
      trigger={
        <Button>
          <HugeiconsIcon icon={Add01Icon} size={16} />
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
