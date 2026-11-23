import { CalendarIcon, LayoutDashboardIcon, SettingsIcon, UsersIcon } from "lucide-react";
import { SidebarGroup, SidebarGroupLabel } from "@/components/ui/sidebar";
import { NavMenu } from "@/components/shell/nav-menu";
import type { NavItem } from "@/components/shell/nav-types";
import { useOrg } from "@/lib/use-org";
import type { Permission } from "@/shared/permissions";

type GuardedNavItem = NavItem & { permission: Permission };

const ORG_NAV_ITEMS: readonly GuardedNavItem[] = [
  {
    label: "Overview",
    to: "/dashboard",
    icon: LayoutDashboardIcon,
    exact: true,
    permission: "analytics:read",
  },
  { label: "Events", to: "/dashboard/events", icon: CalendarIcon, permission: "events:read" },
  { label: "Access", to: "/dashboard/access", icon: UsersIcon, permission: "access:manage" },
  { label: "Settings", to: "/dashboard/settings", icon: SettingsIcon, permission: "org:manage" },
];

export function OrgNav() {
  const { can } = useOrg();
  const items: NavItem[] = ORG_NAV_ITEMS.filter((item) => can(item.permission));

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Organisation</SidebarGroupLabel>
      <NavMenu items={items} />
    </SidebarGroup>
  );
}
