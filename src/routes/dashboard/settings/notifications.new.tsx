import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { RouteErrorScreen } from "@/components/route-error";
import { NotificationEditor } from "@/features/notifications/notification-editor";
import { loadDashboardRoute } from "@/lib/dashboard-load";

/** Settings route for creating a new Notification destination. */
export const Route = createFileRoute("/dashboard/settings/notifications/new")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await query(convexQuery(api.notifications.manage.list, {}));
      }),
  },
  errorComponent: RouteErrorScreen,
  component: NotificationEditor,
});
