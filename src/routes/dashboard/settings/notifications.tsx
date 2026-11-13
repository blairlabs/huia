import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PlusIcon } from "lucide-react";
import { SettingsPage, SettingsSection } from "@/components/settings/settings-layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { NotificationDialog } from "@/features/notifications/notification-dialog";
import { NotificationList } from "@/features/notifications/notification-list";
import { NotificationsSkeleton } from "@/features/notifications/notifications-skeleton";
import type { NotificationRecord } from "@/features/notifications/notification-types";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/settings/notifications")({
  component: NotificationsSettings,
});

function NotificationsSettings() {
  const { org, isAdmin } = useOrg();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<NotificationRecord | null>(null);

  const { data: notifications, isPending } = useQuery(
    convexQuery(api.notifications.manage.list, isAdmin ? {} : "skip"),
  );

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
    <SettingsPage
      title="Notifications"
      description="Get notified when people register, check in, or an Event changes."
      autoSave={false}
    >
      <SettingsSection
        title="Destinations"
        description="Choose exactly what each Notification covers."
        action={
          <Button type="button" size="sm" onClick={openCreate}>
            <PlusIcon size={16} />
            Add notification
          </Button>
        }
      >
        <NotificationList
          notifications={notifications ?? []}
          timeZone={org.timeZone}
          onEdit={openEdit}
          onCreate={openCreate}
        />
      </SettingsSection>

      <NotificationDialog
        key={editing?._id ?? "new"}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        notification={editing ?? undefined}
      />
    </SettingsPage>
  );
}
