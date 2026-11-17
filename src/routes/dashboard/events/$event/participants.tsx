import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { ParticipantsTableSkeleton } from "@/features/participants/participants-table-skeleton";
import { ParticipantsDataTable } from "@/features/participants/participants-table";
import {
  participantsSearchSchema,
  type ParticipantsSearch,
} from "@/features/participants/participants-search";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/participants")({
  validateSearch: participantsSearchSchema,
  component: Participants,
});

function Participants() {
  const { eventId, event } = useEvent();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const { data: fields } = useQuery(
    convexQuery(api.participantFields.listForParticipantTable, { eventId }),
  );

  if (event === null) throw notFound();

  if (event === undefined || fields === undefined) return <ParticipantsTableSkeleton />;

  return (
    <ParticipantsDataTable
      key={event._id}
      event={event}
      fields={fields}
      search={search}
      onSearchChange={(patch: ParticipantsSearch) =>
        void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
      }
    />
  );
}
