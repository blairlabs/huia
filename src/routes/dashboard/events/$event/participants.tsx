import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ParticipantsTableSkeleton } from "@/components/dashboard/skeletons/participants-table-skeleton";
import { ParticipantsDataTable } from "@/components/dashboard/participants-data-table";
import { describeListCount } from "@/lib/describe-list-count";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/participants")({
  component: Participants,
});

function Participants() {
  const { eventId } = useEvent();

  const { data: registrations } = useQuery(
    convexQuery(api.registrations.listForEvent, { eventId }),
  );

  const { data: fields } = useQuery(
    convexQuery(api.participantFields.listForParticipantTable, { eventId }),
  );

  const isLoading = registrations === undefined || fields === undefined;

  if (isLoading) return <ParticipantsTableSkeleton />;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Participants</Text>
        <Text variant="muted">
          {describeListCount(registrations, {
            singular: "registration",
            plural: "registrations",
          })}
        </Text>
      </Stack>

      <ParticipantsDataTable eventId={eventId} registrations={registrations.rows} fields={fields} />
    </Stack>
  );
}
