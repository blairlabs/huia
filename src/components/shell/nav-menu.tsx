import { useState } from "react";
import type { ComponentProps, MouseEvent } from "react";
import { Link, createLink } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import {
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { navGroupContainsPath } from "@/components/shell/dashboard-sections";
import type { NavItem, NavSubItem } from "@/components/shell/nav-types";
import { useDashboardPathname } from "@/components/shell/use-dashboard-pathname";

const NavLink = createLink(function NavAnchor({
  children,
  current,
  ...props
}: ComponentProps<"a"> & { current: boolean }) {
  return (
    <a
      {...props}
      aria-current={current ? "page" : undefined}
      data-status={current ? "active" : undefined}
    >
      {children}
    </a>
  );
});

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

/** Renders sidebar navigation links and collapsible sub-item groups, closing the mobile sidebar on a plain left-click of a top-level link. */
export function NavMenu({ items }: { items: NavItem[] }) {
  const pathname = useDashboardPathname().replace(/\/$/, "");
  const { isMobile, setOpenMobile } = useSidebar();

  function closeMobileSidebar(event: MouseEvent<HTMLAnchorElement>) {
    if (
      !event.defaultPrevented &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      setOpenMobile(false);
    }
  }

  return (
    <SidebarMenu>
      {items.map((item) => {
        if (item.items)
          return (
            <NavItemWithSubitems
              key={item.to}
              item={item}
              items={item.items}
              pathname={pathname}
              siblings={items}
            />
          );

        const current = pathname === item.to || (!item.exact && pathname.startsWith(`${item.to}/`));

        return (
          <SidebarMenuItem key={item.to}>
            <NavLink
              to={item.to}
              current={current}
              onClick={isMobile ? closeMobileSidebar : undefined}
            >
              <SidebarMenuButton isActive={current} render={<span />}>
                <item.icon />
                <span>{item.label}</span>
              </SidebarMenuButton>
            </NavLink>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}
