import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { RouteErrorScreen } from "@/components/route-error";
import { NotificationEditor } from "@/features/notifications/notification-editor";
import { loadDashboardRoute } from "@/lib/dashboard-load";

/** Settings route for editing an existing Notification destination and its subscribed events. */
export const Route = createFileRoute("/dashboard/settings/notifications/$notificationId")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await query(convexQuery(api.notifications.manage.list, {}));
      }),
  },
  errorComponent: RouteErrorScreen,
  component: EditNotification,
});

function EditNotification() {
  const { notificationId } = Route.useParams();

  return <NotificationEditor notificationId={notificationId} />;
}
