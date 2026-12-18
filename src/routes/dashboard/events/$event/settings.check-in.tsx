import { createFileRoute } from "@tanstack/react-router";
import { EventCheckInSettings } from "@/features/events/check-in-sessions-settings";
import { useEvent } from "@/lib/use-event";

/** Dashboard Event settings route for managing Check-in sessions. */
export const Route = createFileRoute("/dashboard/events/$event/settings/check-in")({
  component: CheckInSettings,
});

function CheckInSettings() {
  const { event } = useEvent();

  if (!event) return null;

  return <EventCheckInSettings key={event._id} event={event} />;
}
