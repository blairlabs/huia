import { createFileRoute, notFound } from "@tanstack/react-router";
import { PaymentsTableSkeleton } from "@/features/payments/payments-table-skeleton";
import { PaymentsDataTable } from "@/features/payments/payments-table";
import { paymentsSearchSchema, type PaymentsSearch } from "@/features/payments/payments-search";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/payments")({
  validateSearch: paymentsSearchSchema,
  component: Payments,
});

function Payments() {
  const { event } = useEvent();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  if (event === null) throw notFound();

  if (event === undefined) return <PaymentsTableSkeleton />;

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
