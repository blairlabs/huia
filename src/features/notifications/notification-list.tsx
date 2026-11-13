import { BellIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsGroup } from "@/components/settings/settings-layout";
import { NotificationCard } from "@/features/notifications/notification-card";
import type { NotificationRecord } from "@/features/notifications/notification-types";
import { EmptyState } from "@/components/empty-state";

export function NotificationList({
  notifications,
  timeZone,
  onEdit,
  onCreate,
}: {
  notifications: NotificationRecord[];
  timeZone: string;
  onEdit: (notification: NotificationRecord) => void;
  onCreate: () => void;
}) {
  if (notifications.length === 0) {
    return (
      <EmptyState
        bordered
        icon={BellIcon}
        title="No notifications"
        action={
          <Button type="button" size="sm" variant="outline" onClick={onCreate}>
            <PlusIcon size={16} />
            Add notification
          </Button>
        }
        description="Add a Notification to get a message about registrations, check-ins, payments, and Event changes."
      />
    );
  }

  return (
    <SettingsGroup>
      {notifications.map((notification) => (
        <NotificationCard
          key={notification._id}
          notification={notification}
          timeZone={timeZone}
          onEdit={onEdit}
        />
      ))}
    </SettingsGroup>
  );
}
