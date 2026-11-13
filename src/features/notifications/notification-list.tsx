import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Stack } from "@/components/layout";
import { NotificationCard } from "@/features/notifications/notification-card";
import type { NotificationRecord } from "@/features/notifications/notification-types";

export function NotificationList({
  notifications,
  timeZone,
  onEdit,
}: {
  notifications: NotificationRecord[];
  timeZone: string;
  onEdit: (notification: NotificationRecord) => void;
}) {
  if (notifications.length === 0) {
    return (
      <Empty className="rounded-2xl border">
        <EmptyHeader>
          <EmptyTitle>No notifications</EmptyTitle>
          <EmptyDescription>
            Add a Notification to get a message about registrations, check-ins, payments, and Event
            changes.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <Stack gap={4}>
      {notifications.map((notification) => (
        <NotificationCard
          key={notification._id}
          notification={notification}
          timeZone={timeZone}
          onEdit={onEdit}
        />
      ))}
    </Stack>
  );
}
