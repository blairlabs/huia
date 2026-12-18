import type { Id } from "@/convex/_generated/dataModel";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { asOptionalId, useRouteParams } from "@/lib/ids";
import { SidebarOrgBrand } from "@/components/shell/sidebar-org-brand";
import { EventNav } from "@/components/shell/event-nav";
import { OrgNav } from "@/components/shell/org-nav";
import { SettingsNav } from "@/components/shell/settings-nav";
import { UserButton } from "@/components/shell/user-button";
import { useDashboardPathname } from "@/components/shell/use-dashboard-pathname";

function SidebarNav({
  isSettingsPage,
  eventId,
}: {
  isSettingsPage: boolean;
  eventId: Id<"events"> | undefined;
}) {
  if (isSettingsPage) return <SettingsNav />;

  if (eventId) return <EventNav eventId={eventId} />;

  return <OrgNav />;
}

/** Dashboard sidebar displaying Organisation branding, route-scoped navigation (settings, Event, or Organisation), and the current user menu. */
export function AppSidebar() {
  const params = useRouteParams();
  const eventId = asOptionalId<"events">(params.event);

  const isSettingsPage = useDashboardPathname().startsWith("/dashboard/settings");

  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        <SidebarOrgBrand />
      </SidebarHeader>
      <SidebarContent>
        <SidebarNav isSettingsPage={isSettingsPage} eventId={eventId} />
      </SidebarContent>
      <SidebarFooter>
        <UserButton />
      </SidebarFooter>
    </Sidebar>
  );
}
