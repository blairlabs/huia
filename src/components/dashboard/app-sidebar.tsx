import { useRouterState } from "@tanstack/react-router";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { asOptionalId, useRouteParams } from "@/lib/ids";
import { SidebarOrgBrand } from "./sidebar-org-brand";
import { EventNav } from "./sidebar/event-nav";
import { OrgNav } from "./sidebar/org-nav";
import { SettingsNav } from "./sidebar/settings-nav";
import { UserButton } from "./user-button";

export function AppSidebar() {
  const params = useRouteParams();
  const eventId = asOptionalId<"events">(params.event);

  const isSettingsPage = useRouterState({
    select: (state) => state.location.pathname.startsWith("/dashboard/settings"),
  });

  return (
    <Sidebar>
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
