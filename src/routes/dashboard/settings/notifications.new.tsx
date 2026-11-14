import { createFileRoute } from "@tanstack/react-router";
import { NotificationEditor } from "@/features/notifications/notification-editor";

export const Route = createFileRoute("/dashboard/settings/notifications/new")({
  component: NotificationEditor,
});
