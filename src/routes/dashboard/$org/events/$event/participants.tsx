import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ParticipantsTableSkeleton } from "@/components/dashboard/skeletons";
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

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Participants</Text>
        <Text variant="muted">
          <span className="tabular-nums">{registrations.length}</span> registration(s)
        </Text>
      </Stack>

      <ParticipantsDataTable eventId={eventId} registrations={registrations} fields={fields} />
    </Stack>
  );
}
