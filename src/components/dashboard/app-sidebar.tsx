import { useParams, useRouterState } from "@tanstack/react-router";
import type { Id } from "@/convex/_generated/dataModel";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { SidebarOrgBrand } from "./sidebar-org-brand";
import { EventNav } from "./sidebar/event-nav";
import { OrgNav } from "./sidebar/org-nav";
import { SettingsNav } from "./sidebar/settings-nav";
import { UserButton } from "./user-button";

export function AppSidebar() {
  const params = useParams({ strict: false }) as { event?: string };
  const eventId = params.event as Id<"events"> | undefined;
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
