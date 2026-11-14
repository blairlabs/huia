import { useRouterState } from "@tanstack/react-router";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { asOptionalId, useRouteParams } from "@/lib/ids";
import { SidebarOrgBrand } from "@/components/shell/sidebar-org-brand";
import { EventNav } from "@/components/shell/event-nav";
import { OrgNav } from "@/components/shell/org-nav";
import { SettingsNav } from "@/components/shell/settings-nav";
import { UserButton } from "@/components/shell/user-button";

export function AppSidebar() {
  const params = useRouteParams();
  const eventId = asOptionalId<"events">(params.event);

  const isSettingsPage = useRouterState({
    select: (state) => state.location.pathname.startsWith("/dashboard/settings"),
  });

  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        <SidebarOrgBrand />
      </SidebarHeader>
      <SidebarContent>
        {isSettingsPage ? <SettingsNav /> : eventId ? <EventNav eventId={eventId} /> : <OrgNav />}
      </SidebarContent>
      <SidebarFooter>
        <UserButton />
      </SidebarFooter>
    </Sidebar>
  );
}
