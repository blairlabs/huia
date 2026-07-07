import { Settings02Icon, UserIcon } from "@hugeicons/core-free-icons";
import { SidebarGroup, SidebarGroupLabel } from "@/components/ui/sidebar";
import { NavMenu } from "./nav-menu";
import type { NavItem } from "./types";

const items: NavItem[] = [
  {
    label: "General",
    to: "/dashboard/settings",
    icon: Settings02Icon,
    exact: true,
  },
  { label: "Account", to: "/dashboard/settings/account", icon: UserIcon },
];

export function SettingsNav() {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Settings</SidebarGroupLabel>
      <NavMenu items={items} />
    </SidebarGroup>
  );
}
