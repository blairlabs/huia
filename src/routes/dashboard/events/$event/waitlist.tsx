import { createFileRoute, notFound } from "@tanstack/react-router";
import { ParticipantsTableSkeleton } from "@/features/participants/participants-table-skeleton";
import { WaitlistDataTable } from "@/features/waitlist/waitlist-table";
import { waitlistSearchSchema, type WaitlistSearch } from "@/features/waitlist/waitlist-search";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/waitlist")({
  validateSearch: waitlistSearchSchema,
  component: Waitlist,
});

function Waitlist() {
  const { event } = useEvent();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  if (event === null) throw notFound();

  if (event === undefined) return <ParticipantsTableSkeleton />;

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
