import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { ParticipantsDataTable } from "@/features/participants/participants-table";
import { loadAdminEvent } from "@/features/events/admin-event-load";
import { EventViewLoading } from "@/features/events/event-view-loading";
import { RouteErrorScreen } from "@/components/route-error";
import {
  participantsSearchSchema,
  type ParticipantsSearch,
} from "@/features/participants/participants-search";
import { useEvent } from "@/lib/use-event";
import type { ParticipantField } from "@/features/participants/participant-types";

const EMPTY_FIELDS: ParticipantField[] = [];

export const Route = createFileRoute("/dashboard/events/$event/participants")({
  codeSplitGroupings: [["component"]],
  validateSearch: participantsSearchSchema,
  loaderDeps: ({ search }) => ({
    initial:
      !search.q?.trim() &&
      (!search.sort || search.sort === "registered") &&
      search.order !== "asc" &&
      !search.checkIn &&
      !search.sessionCheckIn,
  }),
  loader: {
    staleReloadMode: "blocking",
    handler: (args) => loadAdminEvent(args, "participants", args.deps.initial),
  },
  errorComponent: RouteErrorScreen,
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

  if (event === undefined) return <EventViewLoading title="Participants" />;

  return (
    <ParticipantsDataTable
      key={event._id}
      event={event}
      fields={fields ?? EMPTY_FIELDS}
      fieldsLoading={fields === undefined}
      search={search}
      onSearchChange={(patch: ParticipantsSearch) =>
        void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
      }
    />
  );
}
