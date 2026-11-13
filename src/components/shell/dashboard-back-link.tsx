import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";

export function DashboardBackLink() {
  return (
    <SidebarMenuItem>
      <Link to="/dashboard">
        <SidebarMenuButton render={<span />}>
          <ChevronLeftIcon size={16} />
          <span>Dashboard</span>
        </SidebarMenuButton>
      </Link>
    </SidebarMenuItem>
  );
}
