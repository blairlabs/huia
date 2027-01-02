import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { FIRST_TABLE_PAGE, participantsListQuery } from "@/features/events/event-table-queries";
import { ParticipantsDataTable } from "@/features/participants/participants-table";
import { participantsSearchSchema } from "@/features/participants/participants-search";
import type { ParticipantsSearch } from "@/features/participants/participants-search";
import { eventByIdQuery } from "@/lib/convex-queries";
import { orgPageQuery } from "@/features/organization/queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";
import { useEvent } from "@/lib/use-event";
import type { ParticipantField } from "@/features/participants/participant-types";

const EMPTY_FIELDS: ParticipantField[] = [];

/** Dashboard route displaying an Event's searchable, sortable Participants and Registrations table. */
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
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await Promise.all([
          query(eventByIdQuery(eventId)),
          query(convexQuery(api.participantFields.listForParticipantTable, { eventId })),
          query(orgPageQuery),
          args.deps.initial ? query(participantsListQuery(eventId, FIRST_TABLE_PAGE)) : undefined,
        ]);
      }),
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

  if (event === undefined) return <PageLoading label="Loading participants" />;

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
