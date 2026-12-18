import { Outlet, createFileRoute } from "@tanstack/react-router";

/** Layout route rendering nested Organisation and account settings pages. */
export const Route = createFileRoute("/dashboard/settings")({
  component: SettingsLayout,
});

function SettingsLayout() {
  return <Outlet />;
}
