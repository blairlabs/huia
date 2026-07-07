import { useParams, useRouterState } from "@tanstack/react-router";
import type { Id } from "@/convex/_generated/dataModel";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { EventNav } from "./sidebar/event-nav";
import { OrgNav } from "./sidebar/org-nav";
import { SettingsNav } from "./sidebar/settings-nav";
import { OrgSwitcher } from "./org-switcher";
import { UserButton } from "./user-button";

export function AppSidebar() {
  const params = useParams({ strict: false }) as {
    org?: string;
    event?: string;
  };
  const orgSlug = params.org;
  const eventId = params.event as Id<"events"> | undefined;
  const isSettingsPage = useRouterState({
    select: (state) => state.location.pathname.startsWith("/dashboard/settings"),
  });
  return (
    <Sidebar>
      <SidebarHeader>
        <OrgSwitcher currentSlug={orgSlug} />
      </SidebarHeader>
      <SidebarContent>
        {isSettingsPage ? (
          <SettingsNav />
        ) : eventId && orgSlug ? (
          <EventNav orgSlug={orgSlug} eventId={eventId} />
        ) : orgSlug ? (
          <OrgNav orgSlug={orgSlug} />
        ) : null}
      </SidebarContent>
      <SidebarFooter>
        <UserButton />
      </SidebarFooter>
    </Sidebar>
  );
}
