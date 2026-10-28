import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { EntityAvatar } from "@/components/entity-avatar";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

/** The organisation's mark and name at the top of the dashboard sidebar. */
export function SidebarOrgBrand() {
  const { data: org } = useQuery(convexQuery(api.organizations.get));

  if (org === undefined) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton size="lg" className="pointer-events-none">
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
        <Link to="/dashboard">
          <SidebarMenuButton size="lg">
            <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} className="size-8" />
            <span className="flex-1 truncate text-left text-sm font-medium">{org.name}</span>
          </SidebarMenuButton>
        </Link>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
