import { notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PageLoading } from "@/components/page-loading";
import { SettingsPage } from "@/components/settings/settings-layout";
import { Text } from "@/components/text";
import { NotificationForm } from "@/features/notifications/notification-form";
import { useOrg } from "@/lib/use-org";

/**
 * Settings page for adding a Notification or editing one by id, restricted to Admins and throwing
 * `notFound` when a requested id does not exist.
 */
export function NotificationEditor({ notificationId }: { notificationId?: string }) {
  const { isAdmin } = useOrg();

  const { data: notifications } = useQuery(
    convexQuery(api.notifications.manage.list, isAdmin ? {} : "skip"),
  );

  if (!isAdmin) return <Text variant="muted">Only admins can manage notifications.</Text>;

  if (notifications === undefined) return <PageLoading label="Loading notification" />;

  const notification = notifications.find((item) => item._id === notificationId);

  if (notificationId && !notification) throw notFound();

  return (
    <SettingsPage title={notification ? "Edit notification" : "Add notification"} autoSave={false}>
      <NotificationForm key={notificationId ?? "new"} notification={notification} />
    </SettingsPage>
  );
}
