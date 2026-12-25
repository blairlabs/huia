import { createFileRoute } from "@tanstack/react-router";

/** Layout route grouping nested Notification settings pages; with no component it renders their `<Outlet />`. */
export const Route = createFileRoute("/dashboard/settings/notifications")({});
