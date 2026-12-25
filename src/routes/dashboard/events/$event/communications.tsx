import { createFileRoute } from "@tanstack/react-router";

/** Layout route grouping nested Campaign routes under an Event's communications tab; with no component it renders their `<Outlet />`. */
export const Route = createFileRoute("/dashboard/events/$event/communications")({});
