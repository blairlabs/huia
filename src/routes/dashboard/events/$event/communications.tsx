import { Outlet, createFileRoute } from "@tanstack/react-router";

/** Layout route rendering nested Campaign routes under an Event's communications tab. */
export const Route = createFileRoute("/dashboard/events/$event/communications")({
  component: () => <Outlet />,
});
