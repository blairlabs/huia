import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Row } from "@/components/layout";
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
import type { OverviewEvent } from "@/features/overview/overview-events";

function CapacityCell({ event }: { event: OverviewEvent }) {
  if (event.capacity <= 0) return <span className="text-muted-foreground">Unlimited</span>;

  const committed = event.registeredCount + event.heldCount;
  const share = Math.min(100, Math.round((committed / event.capacity) * 100));

  return (
    <Row gap={2}>
      <Meter value={share} aria-label={`${event.name} capacity`} className="w-20">
        <MeterTrack className="h-1.5">
          <MeterIndicator
            className={share >= 100 ? "bg-info" : share >= 80 ? "bg-warning" : undefined}
          />
        </MeterTrack>
      </Meter>
      <span className="text-muted-foreground tabular-nums">
        {committed} / {event.capacity}
      </span>
    </Row>
  );
}

function StatusCell({ event }: { event: OverviewEvent }) {
  if (event.status === "accepting" && isEventFull(event)) return <Badge variant="info">Full</Badge>;

  return (
    <Badge variant={eventStatusBadgeVariant(event.status)}>{eventStatusLabel(event.status)}</Badge>
  );
}

export function OverviewEventsTable({ events }: { events: ReadonlyArray<OverviewEvent> }) {
  return (
    <div className="overflow-hidden rounded-2xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Event</TableHead>
            <TableHead>Starts</TableHead>
            <TableHead className="hidden md:table-cell">Capacity</TableHead>
            <TableHead className="text-right">Registrations</TableHead>
            <TableHead className="pr-4 text-right">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event) => (
            <TableRow key={event._id}>
              <TableCell className="pl-4 font-medium">
                <Link
                  to="/dashboard/events/$event"
                  params={{ event: event._id }}
                  className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {event.name}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">{formatEventDates(event)}</TableCell>
              <TableCell className="hidden md:table-cell">
                <CapacityCell event={event} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {event.status === "waitlist"
                  ? `${event.waitlistCount} waiting`
                  : event.registeredCount}
              </TableCell>
              <TableCell className="pr-4 text-right">
                <StatusCell event={event} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
