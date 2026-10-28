import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ParticipantsTableSkeleton } from "@/components/dashboard/skeletons";
import { WaitlistDataTable } from "@/components/dashboard/waitlist-data-table";
import { describeListCount } from "@/lib/describe-list-count";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/$org/events/$event/waitlist")({
  component: Waitlist,
});

function Waitlist() {
  const { eventId, event } = useEvent();
  const entries = useQuery(api.waitlist.listForEvent, event ? { eventId } : "skip");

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
