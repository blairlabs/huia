import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { useOrg } from "@/lib/use-org";

/** Sidebar back link returning to the Organisation dashboard when `analytics:read` is granted, or to the Events list otherwise. */
export function DashboardBackLink() {
  const { can } = useOrg();
  const to = can("analytics:read") ? "/dashboard" : "/dashboard/events";

  return (
    <SidebarMenuItem>
      <Link to={to}>
        <SidebarMenuButton render={<span />}>
          <ChevronLeftIcon />
          <span>{can("analytics:read") ? "Dashboard" : "Events"}</span>
        </SidebarMenuButton>
      </Link>
    </SidebarMenuItem>
  );
}
