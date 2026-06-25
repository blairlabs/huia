import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ParticipantsTableSkeleton } from "@/components/dashboard/skeletons/participants-table-skeleton";
import { ParticipantsDataTable } from "@/components/dashboard/participants-data-table";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/$org/events/$event/participants")({
  component: Participants,
});

function Participants() {
  const { eventId } = useEvent();
  const registrations = useQuery(api.registrations.listForEvent, { eventId });
  const fields = useQuery(api.participantFields.listForParticipantTable, { eventId });

  const isLoading = registrations === undefined || fields === undefined;

  if (isLoading) return <ParticipantsTableSkeleton />;

  const hasRegistrations = registrations.length > 0;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Participants</Text>
        <Text variant="muted">
          <span className="tabular-nums">{registrations.length}</span> registration(s)
        </Text>
      </Stack>

      {hasRegistrations ? (
        <ParticipantsDataTable registrations={registrations} fields={fields} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No registrations yet</EmptyTitle>
            <EmptyDescription>
              Registrations will appear here when attendees sign up.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </Stack>
  );
}
