import { createFileRoute } from "@tanstack/react-router";
import { EventRegistrationSettings } from "@/features/events/event-settings-pages";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/settings/registration")({
  component: RegistrationSettings,
});

function RegistrationSettings() {
  const { event } = useEvent();

  if (!event) return null;

  return <EventRegistrationSettings key={event._id} event={event} />;
}
