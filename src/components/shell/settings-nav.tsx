import { BellIcon, Building2Icon, UserIcon } from "lucide-react";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from "@/components/ui/sidebar";
import { DashboardBackLink } from "@/components/shell/dashboard-back-link";
import { NavMenu } from "@/components/shell/nav-menu";
import type { NavItem } from "@/components/shell/nav-types";
import { useOrg } from "@/lib/use-org";
import type { Permission } from "@/shared/permissions";

type GuardedSettingsItem = NavItem & { permission?: Permission };

const SETTINGS_ITEMS: readonly GuardedSettingsItem[] = [
  {
    label: "Organisation",
    to: "/dashboard/settings",
    icon: Building2Icon,
    permission: "org:manage",
    items: [
      { label: "General", to: "/dashboard/settings" },
      { label: "Branding", to: "/dashboard/settings/branding" },
      { label: "Links", to: "/dashboard/settings/links" },
      { label: "Allowlist", to: "/dashboard/settings/allowlist" },
    ],
  },
  {
    label: "Notifications",
    to: "/dashboard/settings/notifications",
    icon: BellIcon,
    permission: "notifications:manage",
  },
  { label: "Account", to: "/dashboard/settings/account", icon: UserIcon },
];

export function SettingsNav() {
  const { can } = useOrg();

  const items: NavItem[] = SETTINGS_ITEMS.filter(
    (item) => item.permission === undefined || can(item.permission),
  );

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
