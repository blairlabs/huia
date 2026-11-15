import { useRouterState } from "@tanstack/react-router";
import type { Id } from "@/convex/_generated/dataModel";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { asOptionalId, useRouteParams } from "@/lib/ids";
import { SidebarOrgBrand } from "@/components/shell/sidebar-org-brand";
import { EventNav } from "@/components/shell/event-nav";
import { OrgNav } from "@/components/shell/org-nav";
import { SettingsNav } from "@/components/shell/settings-nav";
import { UserButton } from "@/components/shell/user-button";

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
        <SidebarNav isSettingsPage={isSettingsPage} eventId={eventId} />
      </SidebarContent>
      <SidebarFooter>
        <UserButton />
      </SidebarFooter>
    </Sidebar>
  );
}
