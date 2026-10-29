import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import {
  NotificationDialog,
  NotificationList,
  NotificationsSkeleton,
  type NotificationRecord,
} from "@/components/dashboard/notifications";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/notifications")({
  component: NotificationsSettings,
});

function NotificationsSettings() {
  const { org, role, isAdmin } = useOrg();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<NotificationRecord | null>(null);

  const { data: notifications, isPending } = useQuery(
    convexQuery(api.notifications.list, isAdmin ? {} : "skip"),
  );

  if (role === undefined) return <NotificationsSkeleton />;

  if (!isAdmin) {
    return <Text variant="muted">Only admins can manage Notifications.</Text>;
  }

  if (org === undefined || isPending) return <NotificationsSkeleton />;

  if (org === null) throw notFound();

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(notification: NotificationRecord) {
    setEditing(notification);
    setDialogOpen(true);
  }

  return (
    <Stack gap={6}>
      <Row className="items-start justify-between gap-4 flex-wrap">
        <Stack gap={1}>
          <Text variant="title">Notifications</Text>
          <Text variant="muted">
            Get notified in Discord or Pushover when someone registers or joins a waitlist. Messages
            include the person's name, Event details, and a dashboard link.
          </Text>
        </Stack>
        <Button type="button" onClick={openCreate}>
          Add notification
        </Button>
      </Row>

      <NotificationList
        notifications={notifications ?? []}
        timeZone={org.timeZone}
        onEdit={openEdit}
      />

      <NotificationDialog
        key={editing?._id ?? "new"}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        notification={editing ?? undefined}
      />
    </Stack>
  );
}
