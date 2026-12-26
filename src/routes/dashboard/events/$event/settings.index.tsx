import { createFileRoute } from "@tanstack/react-router";
import { EventGeneralSettings } from "@/features/events/event-general-settings";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

/** Dashboard Event general settings route for editing details, Location, and deletion. */
export const Route = createFileRoute("/dashboard/events/$event/settings/")({
  component: GeneralSettings,
});

function GeneralSettings() {
  const { isAdmin } = useOrg();
  const { event } = useEvent();
  const navigate = Route.useNavigate();

  if (!event) return null;

  return (
    <EventGeneralSettings
      key={event._id}
      event={event}
      isAdmin={isAdmin}
      onDeleted={() => navigate({ to: "/dashboard/events" })}
    />
  );
}
