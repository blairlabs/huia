import { SidebarGroup, SidebarGroupLabel } from "@/components/ui/sidebar";
import {
  DASHBOARD_PATH,
  ORG_SECTIONS,
  visibleNavItems,
} from "@/components/shell/dashboard-sections";
import { NavMenu } from "@/components/shell/nav-menu";
import { useOrg } from "@/lib/use-org";

/** Sidebar navigation group listing the Organisation-level dashboard sections visible to the current user. */
export function OrgNav() {
  const { can } = useOrg();
  const items = visibleNavItems(ORG_SECTIONS, DASHBOARD_PATH, can);

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Organisation</SidebarGroupLabel>
      <NavMenu items={items} />
    </SidebarGroup>
  );
}
