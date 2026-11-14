import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PlusIcon } from "lucide-react";
import { SettingsPage, SettingsSection } from "@/components/settings/settings-layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { NotificationList } from "@/features/notifications/notification-list";
import { NotificationsSkeleton } from "@/features/notifications/notifications-skeleton";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/notifications/")({
  component: NotificationsSettings,
});

function NotificationsSettings() {
  const { org, isAdmin } = useOrg();
  const navigate = useNavigate();

  const { data: notifications, isPending } = useQuery(
    convexQuery(api.notifications.manage.list, isAdmin ? {} : "skip"),
  );

  if (!isAdmin) {
    return <Text variant="muted">Only admins can manage Notifications.</Text>;
  }

  if (org === undefined || isPending) return <NotificationsSkeleton />;

  if (org === null) throw notFound();

  return (
    <SettingsPage
      title="Notifications"
      description="Get notified when people register, check in, or an Event changes."
      autoSave={false}
    >
      <SettingsSection
        title="Destinations"
        action={
          <Button
            type="button"
            size="sm"
            onClick={() => void navigate({ to: "/dashboard/settings/notifications/new" })}
          >
            <PlusIcon size={16} />
            Add notification
          </Button>
        }
      >
        <NotificationList
          notifications={notifications ?? []}
          timeZone={org.timeZone}
          onEdit={(notification) =>
            void navigate({
              to: "/dashboard/settings/notifications/$notificationId",
              params: { notificationId: notification._id },
            })
          }
          onCreate={() => void navigate({ to: "/dashboard/settings/notifications/new" })}
        />
      </SettingsSection>
    </SettingsPage>
  );
}
