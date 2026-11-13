import { createFileRoute } from "@tanstack/react-router";
import { EventWaitlistSettings } from "@/features/events/event-settings-pages";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/settings/waitlist")({
  component: WaitlistSettings,
});

function WaitlistSettings() {
  const { event } = useEvent();

  if (!event) return null;

  return <EventWaitlistSettings key={event._id} event={event} />;
}
