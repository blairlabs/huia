import { createFileRoute } from "@tanstack/react-router";
import { EventPricingSettings } from "@/features/events/event-settings-pages";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/events/$event/settings/pricing")({
  component: PricingSettings,
});

function PricingSettings() {
  const { event } = useEvent();

  if (!event) return null;

  return <EventPricingSettings key={event._id} event={event} />;
}
