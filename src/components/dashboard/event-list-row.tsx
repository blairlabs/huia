import { Link } from "@tanstack/react-router";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { CardContent } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { eventStatusBadgeVariant, eventStatusLabel, type EventStatus } from "@/lib/event-status";
import { cn } from "@/lib/utils";

export function EventListRow({
  name,
  meta,
  status,
  registrationOpen,
  orgSlug,
  eventId,
}: {
  name: string;
  meta: string;
  status: EventStatus;
  registrationOpen?: boolean;
  orgSlug: string;
  eventId: Id<"events">;
}) {
  return (
    <Link
      to="/dashboard/$org/events/$event"
      params={{ org: orgSlug, event: eventId }}
      className={cn(
        "group/card flex flex-col overflow-hidden rounded-xl bg-card py-0 text-sm text-card-foreground ring-1 ring-foreground/10 [--card-spacing:--spacing(4)] transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
      )}
    >
      <CardContent className="flex items-center justify-between py-4">
        <Stack gap={1}>
          <span className="font-medium">{name}</span>
          <Text variant="muted">{meta}</Text>
        </Stack>
        <Badge variant={eventStatusBadgeVariant(status, registrationOpen)}>
          {eventStatusLabel(status, registrationOpen)}
        </Badge>
      </CardContent>
    </Link>
  );
}
