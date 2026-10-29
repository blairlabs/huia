import { Notification03Icon, Settings02Icon, UserIcon } from "@hugeicons/core-free-icons";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from "@/components/ui/sidebar";
import { DashboardBackLink } from "./dashboard-back-link";
import { NavMenu } from "./nav-menu";
import type { NavItem } from "./nav-types";

const items: NavItem[] = [
  {
    label: "Organisation",
    to: "/dashboard/settings",
    icon: Settings02Icon,
    exact: true,
  },
  {
    label: "Notifications",
    to: "/dashboard/settings/notifications",
    icon: Notification03Icon,
  },
  { label: "Account", to: "/dashboard/settings/account", icon: UserIcon },
];

export function SettingsNav() {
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
