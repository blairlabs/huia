import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/dashboard/events/$event/communications")({
  component: () => <Outlet />,
});
