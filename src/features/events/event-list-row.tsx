import { Link } from "@tanstack/react-router";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Card, CardPanel } from "@/components/ui/card";
import { TextLink } from "@/components/text-link";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import type { EventStatus } from "@/shared/event-status";
import { eventStatusBadgeVariant, eventStatusLabel } from "@/features/events/event-status";

export function EventListRow({
  name,
  meta,
  status,
  eventId,
}: {
  name: string;
  meta: string;
  status: EventStatus;
  eventId: Id<"events">;
}) {
  return (
    <Card className="text-sm transition-colors has-[a:hover]:bg-muted/50">
      <CardPanel size="sm" className="flex items-center justify-between">
        <Stack gap={1}>
          <TextLink
            className="font-medium after:absolute after:inset-0 after:rounded-2xl"
            render={<Link to="/dashboard/events/$event" params={{ event: eventId }} />}
          >
            {name}
          </TextLink>
          <Text variant="muted">{meta}</Text>
        </Stack>
        <Badge variant={eventStatusBadgeVariant(status)}>{eventStatusLabel(status)}</Badge>
      </CardPanel>
    </Card>
  );
}
