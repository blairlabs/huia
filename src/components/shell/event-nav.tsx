import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheckIcon,
  ChevronLeftIcon,
  LayoutDashboardIcon,
  HourglassIcon,
  MailIcon,
  PrinterIcon,
  ReceiptIcon,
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
import { useOrg } from "@/lib/use-org";
import type { Permission } from "@/shared/permissions";

type GuardedNavItem = NavItem & { permission: Permission };

export function EventNav({ eventId }: { eventId: Id<"events"> }) {
  const { can } = useOrg();
  const { data: event } = useQuery(eventByIdQuery(eventId));
  const isLoading = event === undefined;
  const base = `/dashboard/events/${eventId}`;

  const allItems: readonly GuardedNavItem[] = [
    {
      label: "Overview",
      to: base,
      icon: LayoutDashboardIcon,
      exact: true,
      permission: "analytics:read",
    },
    {
      label: "Participants",
      to: `${base}/participants`,
      icon: UsersIcon,
      permission: "participants:read",
    },
    {
      label: "Payments",
      to: `${base}/payments`,
      icon: ReceiptIcon,
      permission: "payments:read",
    },
    {
      label: "Waitlist",
      to: `${base}/waitlist`,
      icon: HourglassIcon,
      permission: "waitlist:manage",
    },
    {
      label: "Communications",
      to: `${base}/communications`,
      icon: MailIcon,
      permission: "campaigns:manage",
    },
    {
      label: "Discounts",
      to: `${base}/discounts`,
      icon: TicketPercentIcon,
      permission: "discounts:manage",
    },
    {
      label: "Printables",
      to: `${base}/printables`,
      icon: PrinterIcon,
      permission: "printables:manage",
    },
    {
      label: "Check-in",
      to: `${base}/check-in`,
      icon: BadgeCheckIcon,
      permission: "check-in:read",
    },
    {
      label: "Settings",
      to: `${base}/settings`,
      icon: SettingsIcon,
      permission: "events:manage",
      items: [
        { label: "General", to: `${base}/settings` },
        { label: "Lifecycle", to: `${base}/settings/lifecycle` },
        { label: "Pricing", to: `${base}/settings/pricing` },
        { label: "Waitlist", to: `${base}/settings/waitlist` },
        { label: "Registration", to: `${base}/settings/registration` },
      ],
    },
  ];

  const items: NavItem[] = allItems.filter((item) => can(item.permission));

  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <Link to="/dashboard/events">
              <SidebarMenuButton render={<span />}>
                <ChevronLeftIcon />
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
