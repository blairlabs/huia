import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import type { NavItem, NavSubItem } from "./nav-types";

function NavItemWithSubitems({
  item,
  items,
  pathname,
}: {
  item: NavItem;
  items: NavSubItem[];
  pathname: string;
}) {
  const open = items.some((sub) => sub.to === pathname);

  return (
    <SidebarMenuItem>
      <Link to={items[0]?.to ?? item.to}>
        <SidebarMenuButton render={<span />} aria-expanded={open}>
          <item.icon size={16} />
          <span>{item.label}</span>
          <ChevronRightIcon
            size={16}
            className={cn(
              "ml-auto text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
          />
        </SidebarMenuButton>
      </Link>
      {open ? (
        <SidebarMenuSub>
          {items.map((sub) => (
            <SidebarMenuSubItem key={sub.to}>
              <SidebarMenuSubButton isActive={sub.to === pathname} render={<Link to={sub.to} />}>
                <span>{sub.label}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      ) : null}
    </SidebarMenuItem>
  );
}

export function NavMenu({ items }: { items: NavItem[] }) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname.replace(/\/$/, ""),
  });

  return (
    <SidebarMenu>
      {items.map((item) =>
        item.items ? (
          <NavItemWithSubitems key={item.to} item={item} items={item.items} pathname={pathname} />
        ) : (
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
        ),
      )}
    </SidebarMenu>
  );
}
