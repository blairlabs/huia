import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Frame } from "@/components/ui/frame";
import { TextLink } from "@/components/text-link";
import { Row, Stack } from "@/components/layout";
import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatEventDates } from "@/lib/format";
import { isEventFull } from "@/shared/seats";
import { eventStatusBadgeVariant, eventStatusLabel } from "@/features/events/event-status";
import { cn } from "@/lib/utils";
import type { EventWithRegistrationCounts } from "@/convex/lib/registrationCounts";

/** Event fields read by EventsTable to render dates, Capacity, counts, and status. */
export type EventsTableEvent = Pick<
  EventWithRegistrationCounts,
  | "_id"
  | "name"
  | "status"
  | "startDate"
  | "endDate"
  | "startTime"
  | "endTime"
  | "capacity"
  | "registeredCount"
  | "waitlistCount"
  | "heldCount"
>;

function CapacityCell({ event }: { event: EventsTableEvent }) {
  if (event.capacity <= 0) return <span className="text-muted-foreground">Unlimited</span>;

  const committed = event.registeredCount + event.heldCount;
  const share = Math.min(100, Math.round((committed / event.capacity) * 100));

  return (
    <Row gap={2}>
      <Meter value={share} aria-label={`${event.name} capacity`} className="w-20">
        <MeterTrack size="sm">
          <MeterIndicator
            className={cn(share >= 80 && share < 100 && "bg-warning", share >= 100 && "bg-info")}
          />
        </MeterTrack>
      </Meter>
      <span className="text-muted-foreground tabular-nums">
        {committed} / {event.capacity}
      </span>
    </Row>
  );
}

function StatusCell({ event, size }: { event: EventsTableEvent; size?: "sm" }) {
  if (event.status === "open" && isEventFull(event)) {
    return (
      <Badge variant="info" size={size}>
        Full
      </Badge>
    );
  }

  return (
    <Badge variant={eventStatusBadgeVariant(event.status)} size={size}>
      {eventStatusLabel(event.status)}
    </Badge>
  );
}

/** Responsive Event table showing starts, Capacity against Registrations and Seat holds, counts, and status; `openToCheckIn` links each Event name to its Check-in screen instead of its overview. */
export function EventsTable({
  events,
  timeZone,
  openToCheckIn = false,
}: {
  events: ReadonlyArray<EventsTableEvent>;
  timeZone: string;
  openToCheckIn?: boolean;
}) {
  return (
    <Frame className="@container">
      <Table variant="card">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Event</TableHead>
            <TableHead className="hidden @xl:table-cell">Starts</TableHead>
            <TableHead className="hidden @3xl:table-cell">Capacity</TableHead>
            <TableHead className="pr-4 text-right @md:pr-2">Registrations</TableHead>
            <TableHead className="hidden pr-4 text-right @md:table-cell">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event) => (
            <TableRow key={event._id}>
              <TableCell className="pl-4 font-medium">
                <Stack gap={1} className="items-start">
                  <TextLink
                    render={
                      openToCheckIn ? (
                        <Link
                          to="/dashboard/events/$event/check-in"
                          params={{ event: event._id }}
                        />
                      ) : (
                        <Link to="/dashboard/events/$event" params={{ event: event._id }} />
                      )
                    }
                  >
                    {event.name}
                  </TextLink>
                  <span className="@md:hidden">
                    <StatusCell event={event} size="sm" />
                  </span>
                </Stack>
              </TableCell>
              <TableCell className="hidden text-muted-foreground @xl:table-cell">
                {formatEventDates(event, timeZone)}
              </TableCell>
              <TableCell className="hidden @3xl:table-cell">
                <CapacityCell event={event} />
              </TableCell>
              <TableCell className="pr-4 text-right tabular-nums @md:pr-2">
                {event.status === "waitlist"
                  ? `${event.waitlistCount} waiting`
                  : event.registeredCount}
              </TableCell>
              <TableCell className="hidden pr-4 text-right @md:table-cell">
                <StatusCell event={event} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Frame>
  );
}
