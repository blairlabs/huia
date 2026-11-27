import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import {
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { navGroupContainsPath } from "@/components/shell/dashboard-sections";
import type { NavItem, NavSubItem } from "@/components/shell/nav-types";

function NavItemWithSubitems({
  item,
  items,
  pathname,
  siblings,
}: {
  item: NavItem;
  items: NavSubItem[];
  pathname: string;
  siblings: readonly NavItem[];
}) {
  const startsOpen = navGroupContainsPath(pathname, item, siblings);
  const [override, setOverride] = useState<{ pathname: string; open: boolean } | null>(null);
  const overrideApplies = override !== null && override.pathname === pathname;

  if (override !== null && !overrideApplies) setOverride(null);

  const open = overrideApplies && override !== null ? override.open : startsOpen;
  const landing = items[0]?.to ?? item.to;
  const subId = `nav-group-${item.to}`;

  return (
    <SidebarMenuItem>
      <SidebarMenuButton render={<Link to={landing} />}>
        <item.icon />
        <span>{item.label}</span>
      </SidebarMenuButton>
      <SidebarMenuAction
        aria-expanded={open}
        aria-controls={subId}
        aria-label={open ? `Collapse ${item.label}` : `Expand ${item.label}`}
        onClick={() => setOverride({ pathname, open: !open })}
      >
        <ChevronRightIcon className={cn("text-muted-foreground", open && "rotate-90")} />
      </SidebarMenuAction>
      {open ? (
        <SidebarMenuSub id={subId}>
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
          <NavItemWithSubitems
            key={item.to}
            item={item}
            items={item.items}
            pathname={pathname}
            siblings={items}
          />
        ) : (
          <SidebarMenuItem key={item.to}>
            <Link to={item.to} activeOptions={{ exact: item.exact ?? false }}>
              {({ isActive }) => (
                <SidebarMenuButton isActive={isActive} render={<span />}>
                  <item.icon />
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
