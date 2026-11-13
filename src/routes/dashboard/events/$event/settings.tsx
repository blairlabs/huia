import { Outlet, createFileRoute, notFound } from "@tanstack/react-router";
import { EventSettingsSkeleton } from "@/features/events/event-settings-skeleton";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/events/$event/settings")({
  component: EventSettingsLayout,
});

function EventSettingsLayout() {
  const { org } = useOrg();
  const { event } = useEvent();

  if (event === undefined || org === undefined) return <EventSettingsSkeleton />;

  if (!event || !org) throw notFound();

  return <Outlet />;
}
