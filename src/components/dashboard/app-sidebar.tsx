import { Link, useParams } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  Calendar03Icon,
  CheckmarkBadge01Icon,
  DashboardSquare01Icon,
  Settings01Icon as SettingsIcon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Brand } from "@/components/brand";
import { ModeToggle } from "@/components/mode-toggle";
import { OrgSwitcher } from "./org-switcher";
import { UserButton } from "./user-button";

type NavItem = { label: string; to: string; icon: IconSvgElement; exact?: boolean };

export function AppSidebar() {
  const params = useParams({ strict: false }) as {
    org?: string;
    event?: string;
  };
  const orgSlug = params.org;
  const eventId = params.event as Id<"events"> | undefined;

  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        <Brand to="/dashboard" className="px-2 py-1" />
        {orgSlug ? <OrgSwitcher currentSlug={orgSlug} /> : null}
      </SidebarHeader>
      <SidebarContent>
        {eventId && orgSlug ? (
          <EventNav orgSlug={orgSlug} eventId={eventId} />
        ) : orgSlug ? (
          <OrgNav orgSlug={orgSlug} />
        ) : null}
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center justify-end px-1">
          <ModeToggle />
        </div>
        <UserButton />
      </SidebarFooter>
    </Sidebar>
  );
}

function NavMenu({ items }: { items: NavItem[] }) {
  return (
    <SidebarMenu>
      {items.map((item) => (
        <SidebarMenuItem key={item.to}>
          <Link to={item.to} activeOptions={{ exact: item.exact ?? false }}>
            {({ isActive }) => (
              <SidebarMenuButton isActive={isActive} render={<span />}>
                <HugeiconsIcon icon={item.icon} size={16} />
                <span>{item.label}</span>
              </SidebarMenuButton>
            )}
          </Link>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

function OrgNav({ orgSlug }: { orgSlug: string }) {
  const base = `/dashboard/${orgSlug}`;
  const items: NavItem[] = [
    { label: "Dashboard", to: base, icon: DashboardSquare01Icon, exact: true },
    { label: "Events", to: `${base}/events`, icon: Calendar03Icon },
    { label: "Members", to: `${base}/members`, icon: UserMultiple02Icon },
    { label: "Settings", to: `${base}/settings`, icon: SettingsIcon },
  ];
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Organisation</SidebarGroupLabel>
      <NavMenu items={items} />
    </SidebarGroup>
  );
}

function EventNav({ orgSlug, eventId }: { orgSlug: string; eventId: Id<"events"> }) {
  const event = useQuery(api.events.getById, { eventId });
  const base = `/dashboard/${orgSlug}/events/${eventId}`;
  const items: NavItem[] = [
    { label: "Overview", to: base, icon: DashboardSquare01Icon, exact: true },
    { label: "Participants", to: `${base}/participants`, icon: UserMultiple02Icon },
    { label: "Check-in", to: `${base}/check-in`, icon: CheckmarkBadge01Icon },
    { label: "Settings", to: `${base}/settings`, icon: SettingsIcon },
  ];
  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <Link to="/dashboard/$org/events" params={{ org: orgSlug }}>
              <SidebarMenuButton render={<span />}>
                <HugeiconsIcon icon={ArrowLeft01Icon} size={16} />
                <span>All events</span>
              </SidebarMenuButton>
            </Link>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <SidebarGroup>
        <SidebarGroupLabel className="truncate">
          {event === undefined ? <Skeleton className="h-3.5 w-28" /> : (event?.name ?? "Event")}
        </SidebarGroupLabel>
        <NavMenu items={items} />
      </SidebarGroup>
    </>
  );
}
