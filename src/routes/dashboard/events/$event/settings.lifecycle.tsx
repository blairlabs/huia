import { createFileRoute } from "@tanstack/react-router";
import { EventLifecycleSettings } from "@/features/events/event-lifecycle-settings";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

/** Dashboard Event settings route for transitioning an Event between Draft, Waitlist, Open, and Closed statuses. */
export const Route = createFileRoute("/dashboard/events/$event/settings/lifecycle")({
  component: LifecycleSettings,
});

function LifecycleSettings() {
  const { can } = useOrg();
  const { event } = useEvent();

  if (!event) return null;

  return (
    <EventLifecycleSettings key={event._id} event={event} canManageEvent={can("events:manage")} />
  );
}
