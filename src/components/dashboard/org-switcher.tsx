import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { EntityAvatar } from "@/components/entity-avatar";
import { OrgSwitcherSkeleton } from "./skeletons";

export function OrgSwitcher({ currentSlug }: { currentSlug: string }) {
  const orgs = useQuery(api.organizations.listForCurrentUser);
  const navigate = useNavigate();
  const current = orgs?.find((o) => o.slug === currentSlug);
  const isLoading = orgs === undefined;

  if (isLoading) return <OrgSwitcherSkeleton />;

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton size="lg">
                <EntityAvatar
                  seed={current?._id ?? ""}
                  name={current?.name}
                  src={current?.logoUrl}
                  className="size-8 rounded-md"
                />
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">
                    {current?.name ?? "Select organisation"}
                  </span>
                  <span className="truncate text-xs text-muted-foreground capitalize">
                    {current?.role}
                  </span>
                </div>
                <HugeiconsIcon icon={UnfoldMoreIcon} size={16} className="ml-auto" />
              </SidebarMenuButton>
            }
          />
          <DropdownMenuContent align="start" side="right" className="w-60">
            <DropdownMenuLabel>Organisations</DropdownMenuLabel>
            {orgs?.map((org) => (
              <DropdownMenuItem
                key={org._id}
                onClick={async () =>
                  await navigate({
                    to: "/dashboard/$org",
                    params: { org: org.slug },
                  })
                }
              >
                <EntityAvatar
                  seed={org._id}
                  name={org.name}
                  src={org.logoUrl}
                  className="size-5 rounded-sm"
                />
                {org.name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={async () => await navigate({ to: "/dashboard/new" })}>
              <HugeiconsIcon icon={Add01Icon} size={16} />
              Create organisation
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
