import { Settings02Icon, UserIcon } from "@hugeicons/core-free-icons";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from "@/components/ui/sidebar";
import { DashboardBackLink } from "./dashboard-back-link";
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

export function SettingsNav({
  orgSlug,
  orgsLoading,
}: {
  orgSlug: string | undefined;
  orgsLoading: boolean;
}) {
  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <DashboardBackLink orgSlug={orgSlug} orgsLoading={orgsLoading} />
        </SidebarMenu>
      </SidebarGroup>
      <SidebarGroup>
        <SidebarGroupLabel>Settings</SidebarGroupLabel>
        <NavMenu items={items} />
      </SidebarGroup>
    </>
  );
}
