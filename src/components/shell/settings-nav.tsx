import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from "@/components/ui/sidebar";
import { DashboardBackLink } from "@/components/shell/dashboard-back-link";
import {
  SETTINGS_PATH,
  SETTINGS_SECTIONS,
  visibleNavItems,
} from "@/components/shell/dashboard-sections";
import { NavMenu } from "@/components/shell/nav-menu";
import { useOrg } from "@/lib/use-org";

/** Sidebar navigation for the dashboard Settings area, including a back link and sections visible for the current Organisation and user permissions. */
export function SettingsNav() {
  const { can, org } = useOrg();

  const items = visibleNavItems(SETTINGS_SECTIONS, SETTINGS_PATH, can, org);

  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <DashboardBackLink />
        </SidebarMenu>
      </SidebarGroup>
      <SidebarGroup>
        <SidebarGroupLabel>Settings</SidebarGroupLabel>
        <NavMenu items={items} />
      </SidebarGroup>
    </>
  );
}
