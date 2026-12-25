import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { EntityAvatar } from "@/components/entity-avatar";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { organizationQuery } from "@/lib/convex-queries";
import { dashboardHomeForAccess } from "@/components/shell/dashboard-route-guard";
import { useOrg } from "@/lib/use-org";

/** Sidebar header link showing the Organisation's avatar and name, or a loading skeleton while undefined. */
export function SidebarOrgBrand() {
  const homePath = dashboardHomeForAccess(useOrg().access);
  const { data: org } = useQuery(organizationQuery());

  if (org === undefined) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton size="lg" className="delayed-reveal pointer-events-none">
            <Skeleton className="size-8 shrink-0 rounded-md" />
            <LineSkeleton className="flex-1 text-sm leading-tight font-medium w-24" />
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }

  if (org === null) return null;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <Link to={homePath}>
          <SidebarMenuButton size="lg">
            <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} />
            <span className="flex-1 truncate text-left text-sm font-medium">{org.name}</span>
          </SidebarMenuButton>
        </Link>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
