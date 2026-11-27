import { Outlet, createFileRoute, notFound, useRouterState } from "@tanstack/react-router";
import type { EventSettingsPage } from "@/features/events/event-settings-skeleton";
import { EventSettingsSkeleton } from "@/features/events/event-settings-skeleton";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/events/$event/settings")({
  component: EventSettingsLayout,
});

function settingsPageForPath(pathname: string): EventSettingsPage {
  const segment = pathname.split("/settings/")[1]?.split("/")[0];

  if (segment === "pricing") return "pricing";

  if (segment === "lifecycle") return "lifecycle";

  if (segment === "registration") return "registration";

  if (segment === "waitlist") return "waitlist";

  if (segment === "check-in") return "check-in";

  if (segment === "discounts") return "discounts";

  return "general";
}

function EventSettingsLayout() {
  const { org } = useOrg();
  const { event } = useEvent();

  const settingsPage = useRouterState({
    select: (state) => settingsPageForPath(state.location.pathname),
  });

  if (event === undefined || org === undefined) {
    return <EventSettingsSkeleton page={settingsPage} />;
  }

  if (!event || !org) throw notFound();

  return <Outlet />;
}
