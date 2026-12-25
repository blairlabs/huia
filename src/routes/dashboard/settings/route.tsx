import { createFileRoute } from "@tanstack/react-router";

/** Layout route grouping nested Organisation and account settings pages; with no component it renders their `<Outlet />`. */
export const Route = createFileRoute("/dashboard/settings")({});
