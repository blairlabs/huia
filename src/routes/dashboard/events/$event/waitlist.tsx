import { createFileRoute, notFound } from "@tanstack/react-router";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { FIRST_TABLE_PAGE, waitlistListQuery } from "@/features/events/event-table-queries";
import { WaitlistDataTable } from "@/features/waitlist/waitlist-table";
import { waitlistSearchSchema } from "@/features/waitlist/waitlist-search";
import type { WaitlistSearch } from "@/features/waitlist/waitlist-search";
import { eventByIdQuery } from "@/lib/convex-queries";
import { orgPageQuery } from "@/features/organization/queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";
import { useEvent } from "@/lib/use-event";

/** Event Waitlist route displaying Waitlist Entries with search and sorting. */
export const Route = createFileRoute("/dashboard/events/$event/waitlist")({
  codeSplitGroupings: [["component"]],
  validateSearch: waitlistSearchSchema,
  loaderDeps: ({ search }) => ({
    initial:
      !search.q?.trim() && (!search.sort || search.sort === "joined") && search.order !== "asc",
  }),
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await Promise.all([
          query(eventByIdQuery(eventId)),
          query(orgPageQuery),
          args.deps.initial ? query(waitlistListQuery(eventId, FIRST_TABLE_PAGE)) : undefined,
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: Waitlist,
});

function Waitlist() {
  const { event } = useEvent();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  if (event === null) throw notFound();

  if (event === undefined) return <PageLoading label="Loading waitlist" />;

  return (
    <WaitlistDataTable
      key={event._id}
      event={event}
      search={search}
      onSearchChange={(patch: WaitlistSearch) =>
        void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
      }
    />
  );
}
