import {
  Calendar03Icon,
  DashboardSquare01Icon,
  Settings01Icon as SettingsIcon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons";
import { SidebarGroup, SidebarGroupLabel } from "@/components/ui/sidebar";
import { NavMenu } from "./nav-menu";
import type { NavItem } from "./types";

export function OrgNav({ orgSlug }: { orgSlug: string }) {
  const base = `/dashboard/${orgSlug}`;
  const items: NavItem[] = [
    { label: "Dashboard", to: base, icon: DashboardSquare01Icon, exact: true },
    { label: "Events", to: `${base}/events`, icon: Calendar03Icon },
    { label: "Members", to: `${base}/members`, icon: UserMultiple02Icon },
    { label: "Settings", to: `${base}/settings`, icon: SettingsIcon },
  ];

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Organisation</SidebarGroupLabel>
      <NavMenu items={items} />
    </SidebarGroup>
  );
}
