import { Link } from "@tanstack/react-router";
import { BellIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsGroup } from "@/components/settings/settings-layout";
import { NotificationCard } from "@/features/notifications/notification-card";
import type { NotificationRecord } from "@/features/notifications/notification-types";
import { EmptyState } from "@/components/empty-state";

/**
 * Lists Notifications as cards with their delivery state and actions, or shows an empty state with
 * a link to add the first Notification.
 */
export function NotificationList({
  notifications,
  timeZone,
}: {
  notifications: NotificationRecord[];
  timeZone: string;
}) {
  if (notifications.length === 0) {
    return (
      <EmptyState
        bordered
        icon={BellIcon}
        title="No notifications"
        action={
          <Button
            size="sm"
            variant="outline"
            render={<Link to="/dashboard/settings/notifications/new" />}
          >
            <PlusIcon />
            Add notification
          </Button>
        }
      />
    );
  }

  return (
    <SettingsGroup>
      {notifications.map((notification) => (
        <NotificationCard key={notification._id} notification={notification} timeZone={timeZone} />
      ))}
    </SettingsGroup>
  );
}
