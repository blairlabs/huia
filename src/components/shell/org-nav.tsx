import { CalendarIcon, LayoutDashboardIcon, SettingsIcon, UsersIcon } from "lucide-react";
import { SidebarGroup, SidebarGroupLabel } from "@/components/ui/sidebar";
import { NavMenu } from "@/components/shell/nav-menu";
import type { NavItem } from "@/components/shell/nav-types";

export function OrgNav() {
  const items: NavItem[] = [
    { label: "Overview", to: "/dashboard", icon: LayoutDashboardIcon, exact: true },
    { label: "Events", to: "/dashboard/events", icon: CalendarIcon },
    { label: "Access", to: "/dashboard/access", icon: UsersIcon },
    { label: "Settings", to: "/dashboard/settings", icon: SettingsIcon },
  ];

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Organisation</SidebarGroupLabel>
      <NavMenu items={items} />
    </SidebarGroup>
  );
}
