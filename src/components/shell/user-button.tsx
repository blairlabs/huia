import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Menu,
  MenuGroup,
  MenuPopup,
  MenuItem,
  MenuGroupLabel,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { EntityAvatar } from "@/components/entity-avatar";
import { personAvatarSeed } from "@/lib/avatar-fallback";
import { replayShellEntrance } from "@/components/shell/shell-entered";
import { signOut } from "@/lib/auth-client";
import { currentUserQuery } from "@/lib/convex-queries";

/** Sidebar account menu showing the signed-in user's avatar and name with Profile and Sign out actions, or `null` when unauthenticated or loading. */
export function UserButton() {
  const { data: user } = useQuery(currentUserQuery());
  const navigate = useNavigate();

  if (!user) return null;

  const name = user.name || user.email || "Account";

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <Menu>
          <MenuTrigger
            render={
              <SidebarMenuButton size="lg">
                <EntityAvatar
                  seed={personAvatarSeed(user)}
                  name={name}
                  src={user.profilePictureUrl}
                />
                <span className="flex-1 truncate text-left text-sm font-medium">{name}</span>
              </SidebarMenuButton>
            }
          />
          <MenuPopup align="end" side="right" className="w-56">
            <MenuGroup>
              <MenuGroupLabel className="truncate">{name}</MenuGroupLabel>
              <MenuItem
                onClick={() => {
                  void navigate({ to: "/dashboard/settings/account" });
                }}
              >
                Profile
              </MenuItem>
            </MenuGroup>
            <MenuSeparator />
            <MenuItem
              onClick={() => {
                replayShellEntrance();
                void signOut();
              }}
            >
              Sign out
            </MenuItem>
          </MenuPopup>
        </Menu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
