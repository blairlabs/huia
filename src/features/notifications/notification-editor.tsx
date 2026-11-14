import { notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { SettingsPage } from "@/components/settings/settings-layout";
import { Text } from "@/components/text";
import { NotificationForm } from "@/features/notifications/notification-form";
import { NotificationsSkeleton } from "@/features/notifications/notifications-skeleton";
import { useOrg } from "@/lib/use-org";

export function NotificationEditor({ notificationId }: { notificationId?: string }) {
  const { isAdmin } = useOrg();

  const { data: notifications } = useQuery(
    convexQuery(api.notifications.manage.list, isAdmin ? {} : "skip"),
  );

  if (!isAdmin) return <Text variant="muted">Only admins can manage Notifications.</Text>;

  if (notifications === undefined) return <NotificationsSkeleton />;

  const notification = notifications.find((item) => item._id === notificationId);

  if (notificationId && !notification) throw notFound();

  return (
    <SettingsPage
      className="max-w-5xl"
      title={notification ? "Edit notification" : "Add notification"}
      description="Choose where messages are delivered and which activity sends a notification."
      autoSave={false}
    >
      <NotificationForm key={notificationId ?? "new"} notification={notification} />
    </SettingsPage>
  );
}
