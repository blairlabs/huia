import {
  Calendar03Icon,
  DashboardSquare01Icon,
  Settings01Icon as SettingsIcon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons";
import { SidebarGroup, SidebarGroupLabel } from "@/components/ui/sidebar";
import { NavMenu } from "./nav-menu";
import type { NavItem } from "./nav-types";

export function OrgNav() {
  const items: NavItem[] = [
    { label: "Overview", to: "/dashboard", icon: DashboardSquare01Icon, exact: true },
    { label: "Events", to: "/dashboard/events", icon: Calendar03Icon },
    { label: "Access", to: "/dashboard/access", icon: UserMultiple02Icon },
    { label: "Settings", to: "/dashboard/settings", icon: SettingsIcon },
  ];

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Organisation</SidebarGroupLabel>
      <NavMenu items={items} />
    </SidebarGroup>
  );
}
