import { createFileRoute, notFound } from "@tanstack/react-router";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { FIRST_TABLE_PAGE, paymentsListQuery } from "@/features/events/event-table-queries";
import { PaymentsDataTable } from "@/features/payments/payments-table";
import { paymentsSearchSchema } from "@/features/payments/payments-search";
import type { PaymentsSearch } from "@/features/payments/payments-search";
import { eventByIdQuery } from "@/lib/convex-queries";
import { orgPageQuery } from "@/features/organization/queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";
import { useEvent } from "@/lib/use-event";

/** Dashboard route displaying an Event's searchable Checkouts and payment statuses. */
export const Route = createFileRoute("/dashboard/events/$event/payments")({
  codeSplitGroupings: [["component"]],
  validateSearch: paymentsSearchSchema,
  loaderDeps: ({ search }) => ({
    initial: !search.q?.trim() && search.order !== "asc" && !search.filter,
  }),
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await Promise.all([
          query(eventByIdQuery(eventId)),
          query(orgPageQuery),
          args.deps.initial ? query(paymentsListQuery(eventId, FIRST_TABLE_PAGE)) : undefined,
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: Payments,
});

function Payments() {
  const { event } = useEvent();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  if (event === null) throw notFound();

  if (event === undefined) return <PageLoading label="Loading payments" />;

  return (
    <PaymentsDataTable
      key={event._id}
      event={event}
      search={search}
      onSearchChange={(patch: PaymentsSearch) =>
        void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
      }
    />
  );
}
