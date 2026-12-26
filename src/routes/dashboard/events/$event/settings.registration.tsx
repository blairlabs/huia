import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { RouteErrorScreen } from "@/components/route-error";
import { EventRegistrationSettings } from "@/features/events/event-registration-settings";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";
import { useEvent } from "@/lib/use-event";

/** Dashboard Event settings route for configuring Participant Fields and Registration rules. */
export const Route = createFileRoute("/dashboard/events/$event/settings/registration")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await query(convexQuery(api.participantFields.listForEvent, { eventId }));
      }),
  },
  errorComponent: RouteErrorScreen,
  component: RegistrationSettings,
});

function RegistrationSettings() {
  const { event } = useEvent();

  if (!event) return null;

  return <EventRegistrationSettings key={event._id} event={event} />;
}
