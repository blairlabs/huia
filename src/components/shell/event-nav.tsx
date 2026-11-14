import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheckIcon,
  ChevronLeftIcon,
  LayoutDashboardIcon,
  HourglassIcon,
  MailIcon,
  PrinterIcon,
  SettingsIcon,
  TicketPercentIcon,
  UsersIcon,
} from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { eventByIdQuery } from "@/lib/convex-queries";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { LineSkeleton } from "@/components/line-skeleton";
import { NavMenu } from "@/components/shell/nav-menu";
import type { NavItem } from "@/components/shell/nav-types";

export function EventNav({ eventId }: { eventId: Id<"events"> }) {
  const { data: event } = useQuery(eventByIdQuery(eventId));
  const isLoading = event === undefined;
  const base = `/dashboard/events/${eventId}`;

  const items: NavItem[] = [
    { label: "Overview", to: base, icon: LayoutDashboardIcon, exact: true },
    { label: "Participants", to: `${base}/participants`, icon: UsersIcon },
    { label: "Waitlist", to: `${base}/waitlist`, icon: HourglassIcon },
    { label: "Communications", to: `${base}/communications`, icon: MailIcon },
    { label: "Discounts", to: `${base}/discounts`, icon: TicketPercentIcon },
    { label: "Printables", to: `${base}/printables`, icon: PrinterIcon },
    { label: "Check-in", to: `${base}/check-in`, icon: BadgeCheckIcon },
    {
      label: "Settings",
      to: `${base}/settings`,
      icon: SettingsIcon,
      items: [
        { label: "General", to: `${base}/settings` },
        { label: "Lifecycle", to: `${base}/settings/lifecycle` },
        { label: "Pricing", to: `${base}/settings/pricing` },
        { label: "Waitlist", to: `${base}/settings/waitlist` },
        { label: "Registration", to: `${base}/settings/registration` },
      ],
    },
  ];

  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <Link to="/dashboard/events">
              <SidebarMenuButton render={<span />}>
                <ChevronLeftIcon size={16} />
                <span>All events</span>
              </SidebarMenuButton>
            </Link>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <SidebarGroup>
        <SidebarGroupLabel className="truncate">
          {isLoading ? (
            <LineSkeleton className="text-xs font-medium w-28" />
          ) : (
            (event?.name ?? "Event")
          )}
        </SidebarGroupLabel>
        <NavMenu items={items} />
      </SidebarGroup>
    </>
  );
}
