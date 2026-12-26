import { createFileRoute } from "@tanstack/react-router";
import { EventPricingSettings } from "@/features/events/event-pricing-settings";
import { useEvent } from "@/lib/use-event";

/** Dashboard Event settings route for turning paid registration on or off and setting the Ticket price. */
export const Route = createFileRoute("/dashboard/events/$event/settings/pricing")({
  component: PricingSettings,
});

function PricingSettings() {
  const { event } = useEvent();

  if (!event) return null;

  return <EventPricingSettings key={event._id} event={event} />;
}
