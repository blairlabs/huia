import { createFileRoute } from "@tanstack/react-router";
import { EventWaitlistSettings } from "@/features/events/event-waitlist-settings";
import { useEvent } from "@/lib/use-event";

/** Event waitlist settings route for editing the confirmation text shown after joining the Waitlist. */
export const Route = createFileRoute("/dashboard/events/$event/settings/waitlist")({
  component: WaitlistSettings,
});

function WaitlistSettings() {
  const { event } = useEvent();

  if (!event) return null;

  return <EventWaitlistSettings key={event._id} event={event} />;
}
