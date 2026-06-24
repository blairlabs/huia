import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { LineSkeleton } from "@/components/line-skeleton";

export function DashboardBackLink({
  orgSlug,
  orgsLoading,
}: {
  orgSlug: string | undefined;
  orgsLoading: boolean;
}) {
  if (orgsLoading) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton render={<span />} className="pointer-events-none">
          <LineSkeleton className="h-4 w-24" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  if (orgSlug) {
    return (
      <SidebarMenuItem>
        <Link to="/dashboard/$org" params={{ org: orgSlug }}>
          <SidebarMenuButton render={<span />}>
            <HugeiconsIcon icon={ArrowLeft01Icon} size={16} />
            <span>Dashboard</span>
          </SidebarMenuButton>
        </Link>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <Link to="/dashboard">
        <SidebarMenuButton render={<span />}>
          <HugeiconsIcon icon={ArrowLeft01Icon} size={16} />
          <span>Dashboard</span>
        </SidebarMenuButton>
      </Link>
    </SidebarMenuItem>
  );
}
