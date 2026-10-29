import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  CheckmarkBadge01Icon,
  DashboardSquare01Icon,
  DiscountTag01Icon,
  Mail01Icon,
  PrinterIcon,
  Settings01Icon as SettingsIcon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { LineSkeleton } from "@/components/line-skeleton";
import { NavMenu } from "./nav-menu";
import type { NavItem } from "./nav-types";

export function EventNav({ eventId }: { eventId: Id<"events"> }) {
  const { data: event } = useQuery(convexQuery(api.events.getById, { eventId }));
  const isLoading = event === undefined;
  const base = `/dashboard/events/${eventId}`;

  const items: NavItem[] = [
    { label: "Overview", to: base, icon: DashboardSquare01Icon, exact: true },
    { label: "Participants", to: `${base}/participants`, icon: UserMultiple02Icon },
    { label: "Waitlist", to: `${base}/waitlist`, icon: UserMultiple02Icon },
    { label: "Communications", to: `${base}/communications`, icon: Mail01Icon },
    { label: "Discounts", to: `${base}/discounts`, icon: DiscountTag01Icon },
    { label: "Printables", to: `${base}/printables`, icon: PrinterIcon },
    { label: "Check-in", to: `${base}/check-in`, icon: CheckmarkBadge01Icon },
    { label: "Settings", to: `${base}/settings`, icon: SettingsIcon },
  ];

  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <Link to="/dashboard/events">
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
