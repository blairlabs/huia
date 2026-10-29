import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ParticipantsTableSkeleton } from "@/components/dashboard/skeletons/participants-table-skeleton";
import { WaitlistDataTable } from "@/components/dashboard/waitlist-data-table";
import { describeListCount } from "@/lib/describe-list-count";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/waitlist")({
  component: Waitlist,
});

function Waitlist() {
  const { eventId, event } = useEvent();

  const { data: entries } = useQuery(
    convexQuery(api.waitlist.listForEvent, event ? { eventId } : "skip"),
  );

  if (event === undefined) return <ParticipantsTableSkeleton />;

  if (event === null) throw notFound();

  if (entries === undefined) return <ParticipantsTableSkeleton />;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Waitlist</Text>
        <Text variant="muted">
          {describeListCount(entries, { singular: "waitlist entry", plural: "waitlist entries" })}
        </Text>
      </Stack>

      <WaitlistDataTable eventId={eventId} eventSlug={event.slug} entries={entries.rows} />
    </Stack>
  );
}
