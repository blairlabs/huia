import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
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
import { useAuth } from "@/lib/auth";

export function UserButton() {
  const { data: user } = useQuery(convexQuery(api.users.current));
  const { signOut } = useAuth();
  const navigate = useNavigate();

  if (!user) return null;

  const name = user.name || user.email || "Account";

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton size="lg">
                <EntityAvatar seed={user.email} name={name} src={user.profilePictureUrl} />
                <span className="flex-1 truncate text-left text-sm font-medium">{name}</span>
              </SidebarMenuButton>
            }
          />
          <DropdownMenuContent align="end" side="right" className="w-56">
            <DropdownMenuLabel className="truncate">{name}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                void navigate({ to: "/dashboard/settings/account" });
              }}
            >
              Profile
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={async () => {
                signOut();
                await navigate({ to: "/" });
              }}
            >
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
