import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { dashboardHomeForAccess } from "@/components/shell/dashboard-route-guard";
import { useOrg } from "@/lib/use-org";

/** Sidebar back link returning to the Organisation dashboard when `analytics:read` is granted, or to the Events list otherwise. */
export function DashboardBackLink() {
  const to = dashboardHomeForAccess(useOrg().access);

  return (
    <SidebarMenuItem>
      <Link to={to}>
        <SidebarMenuButton render={<span />}>
          <ChevronLeftIcon />
          <span>{to === "/dashboard" ? "Dashboard" : "Events"}</span>
        </SidebarMenuButton>
      </Link>
    </SidebarMenuItem>
  );
}
