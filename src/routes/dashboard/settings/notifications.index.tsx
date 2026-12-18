import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PlusIcon } from "lucide-react";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { SettingsPage, SettingsSection } from "@/components/settings/settings-layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { NotificationList } from "@/features/notifications/notification-list";
import { organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { useOrg } from "@/lib/use-org";

/** Admin-only settings route listing configured Notification destinations for the Organisation. */
export const Route = createFileRoute("/dashboard/settings/notifications/")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(organizationQuery()),
          query(convexQuery(api.notifications.manage.list, {})),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: NotificationsSettings,
});

function NotificationsSettings() {
  const { org, isAdmin } = useOrg();

  const { data: notifications, isPending } = useQuery(
    convexQuery(api.notifications.manage.list, isAdmin ? {} : "skip"),
  );

  if (!isAdmin) {
    return <Text variant="muted">Only admins can manage notifications.</Text>;
  }

  if (org === undefined || isPending) return <PageLoading label="Loading notifications" />;

  if (org === null) throw notFound();

  return (
    <SettingsPage
      title="Notifications"
      description="Get notified when people register, check in, or an event changes."
      autoSave={false}
    >
      <SettingsSection
        title="Destinations"
        action={
          <Button size="sm" render={<Link to="/dashboard/settings/notifications/new" />}>
            <PlusIcon />
            Add notification
          </Button>
        }
      >
        <NotificationList notifications={notifications ?? []} timeZone={org.timeZone} />
      </SettingsSection>
    </SettingsPage>
  );
}
