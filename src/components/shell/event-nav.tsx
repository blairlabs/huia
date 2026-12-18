import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeftIcon } from "lucide-react";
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
import {
  EVENT_SECTIONS,
  EVENTS_PATH,
  visibleNavItems,
} from "@/components/shell/dashboard-sections";
import { NavMenu } from "@/components/shell/nav-menu";
import { useOrg } from "@/lib/use-org";

/** Sidebar navigation for a single Event, linking back to the Events list and rendering the Event's permitted sections. */
export function EventNav({ eventId }: { eventId: Id<"events"> }) {
  const { can } = useOrg();
  const { data: event } = useQuery(eventByIdQuery(eventId));
  const isLoading = event === undefined;
  const items = visibleNavItems(EVENT_SECTIONS, `${EVENTS_PATH}/${eventId}`, can);

  return (
    <>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <Link to={EVENTS_PATH}>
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
            <LineSkeleton className="delayed-reveal text-xs font-medium w-28" />
          ) : (
            (event?.name ?? "Event")
          )}
        </SidebarGroupLabel>
        <NavMenu items={items} />
      </SidebarGroup>
    </>
  );
}
