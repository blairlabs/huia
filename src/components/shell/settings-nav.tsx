import { BellIcon, Building2Icon, UserIcon } from "lucide-react";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from "@/components/ui/sidebar";
import { DashboardBackLink } from "./dashboard-back-link";
import { NavMenu } from "./nav-menu";
import type { NavItem } from "./nav-types";

const items: NavItem[] = [
  {
    label: "Organisation",
    to: "/dashboard/settings",
    icon: Building2Icon,
    items: [
      { label: "General", to: "/dashboard/settings" },
      { label: "Branding", to: "/dashboard/settings/branding" },
      { label: "Policy links", to: "/dashboard/settings/policies" },
    ],
  },
  {
    label: "Notifications",
    to: "/dashboard/settings/notifications",
    icon: BellIcon,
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
