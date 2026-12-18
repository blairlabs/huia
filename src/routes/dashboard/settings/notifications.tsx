import { Outlet, createFileRoute } from "@tanstack/react-router";

/** Layout route rendering nested Notification settings pages. */
export const Route = createFileRoute("/dashboard/settings/notifications")({
  component: () => <Outlet />,
});
