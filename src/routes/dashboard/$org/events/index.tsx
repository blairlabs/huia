import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EventListRow } from "@/components/dashboard/event-list-row";
import { EventsListSkeleton } from "@/components/dashboard/skeletons";
import { SingleFieldDialog } from "@/components/dashboard/single-field-dialog";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/events/")({
  component: EventsList,
});

function EventsList() {
  const { org, isOwner } = useOrg();
  const events = useQuery(api.events.listForOrg, org ? { orgId: org._id } : "skip");
  const navigate = useNavigate();
  const isLoading = org === undefined || events === undefined;
  const isNotFound = org === null;

  if (isLoading) return <EventsListSkeleton showAction={org === undefined || isOwner} />;
  if (isNotFound) throw notFound();

  const hasEvents = events.length > 0;

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Text variant="title">Events</Text>
        {isOwner ? <CreateEventDialog orgId={org._id} /> : null}
      </Row>

      {hasEvents ? (
        <Stack gap={2}>
          {events.map((event) => (
            <EventListRow
              key={event._id}
              name={event.name}
              meta={`/${org.slug}/${event.slug}`}
              status={event.status}
              onSelect={async () =>
                await navigate({
                  to: "/dashboard/$org/events/$event",
                  params: { org: org.slug, event: event._id },
                })
              }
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

function CreateEventDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const create = useMutation(api.events.create);
  const navigate = useNavigate();
  const { org } = useOrg();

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
        const eventId = await create({ orgId, name });
        if (org)
          await navigate({
            to: "/dashboard/$org/events/$event",
            params: { org: org.slug, event: eventId },
          });
      }}
    />
  );
}
