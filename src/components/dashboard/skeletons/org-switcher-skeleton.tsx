import { LineSkeleton } from "@/components/line-skeleton";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";

export function OrgSwitcherSkeleton() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" className="pointer-events-none">
          <Skeleton className="size-8 shrink-0 rounded-md" />
          <div className="grid flex-1 text-left">
            <LineSkeleton className="text-sm leading-tight font-medium w-24" />
            <LineSkeleton className="text-xs text-muted-foreground capitalize w-12" />
          </div>
          <Skeleton className="ml-auto size-4 shrink-0" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
