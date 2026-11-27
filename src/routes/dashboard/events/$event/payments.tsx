import { createFileRoute, notFound } from "@tanstack/react-router";
import { PaymentsDataTable } from "@/features/payments/payments-table";
import { loadAdminEvent } from "@/features/events/admin-event-load";
import { EventViewLoading } from "@/features/events/event-view-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { paymentsSearchSchema, type PaymentsSearch } from "@/features/payments/payments-search";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/payments")({
  codeSplitGroupings: [["component"]],
  validateSearch: paymentsSearchSchema,
  loaderDeps: ({ search }) => ({
    initial: !search.q?.trim() && search.order !== "asc" && !search.filter,
  }),
  loader: {
    staleReloadMode: "blocking",
    handler: (args) => loadAdminEvent(args, "payments", args.deps.initial),
  },
  errorComponent: RouteErrorScreen,
  component: Payments,
});

function Payments() {
  const { event } = useEvent();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  if (event === null) throw notFound();

  if (event === undefined)
    return (
      <EventViewLoading title="Payments" description="Track checkouts, refunds, and disputes." />
    );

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
