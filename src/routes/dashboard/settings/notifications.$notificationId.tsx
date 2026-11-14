import { createFileRoute } from "@tanstack/react-router";
import { NotificationEditor } from "@/features/notifications/notification-editor";

export const Route = createFileRoute("/dashboard/settings/notifications/$notificationId")({
  component: EditNotification,
});

function EditNotification() {
  const { notificationId } = Route.useParams();

  return <NotificationEditor notificationId={notificationId} />;
}
