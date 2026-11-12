import { Link } from "@tanstack/react-router";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import type { NavItem } from "./nav-types";

export function NavMenu({ items }: { items: NavItem[] }) {
  return (
    <SidebarMenu>
      {items.map((item) => (
        <SidebarMenuItem key={item.to}>
          <Link to={item.to} activeOptions={{ exact: item.exact ?? false }}>
            {({ isActive }) => (
              <SidebarMenuButton isActive={isActive} render={<span />}>
                <item.icon size={16} />
                <span>{item.label}</span>
              </SidebarMenuButton>
            )}
          </Link>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
