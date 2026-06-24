import { useParams, useRouterState } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader } from "@/components/ui/sidebar";
import { Brand } from "@/components/brand";
import { useAuth } from "@/lib/auth";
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
  const { organizationId } = useAuth();
  const orgs = useQuery(api.organizations.listForCurrentUser);
  const backOrgSlug =
    orgs?.find((org) => org.workosOrgId === organizationId)?.slug ?? orgs?.[0]?.slug;

  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        <Brand to="/dashboard" className="px-2 py-1" />
        {orgSlug ? <OrgSwitcher currentSlug={orgSlug} /> : null}
      </SidebarHeader>
      <SidebarContent>
        {isSettingsPage ? (
          <SettingsNav orgSlug={backOrgSlug} orgsLoading={orgs === undefined} />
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
