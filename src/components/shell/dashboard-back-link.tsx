import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";

export function DashboardBackLink() {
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
