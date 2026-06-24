import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";

export function OrgSwitcherSkeleton() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" className="pointer-events-none">
          <Skeleton className="size-8 shrink-0 rounded-md" />
          <div className="grid flex-1 text-left">
            <div className="flex h-[17.5px] items-center">
              <Skeleton className="h-3.5 w-24" />
            </div>
            <div className="flex h-4 items-center">
              <Skeleton className="h-3 w-12" />
            </div>
          </div>
          <Skeleton className="ml-auto size-4 shrink-0" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
