import type { ReactNode } from "react";
import { CalendarIcon, MapPinIcon } from "lucide-react";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { formatEventDates } from "@/lib/format";
import { formatPrice } from "@/shared/money";
import type { PublicEvent } from "@/features/public-event/use-public-event";

export function EventSummary({
  event,
  children,
}: {
  event: PublicEvent["event"];
  children?: ReactNode;
}) {
  return (
    <Stack gap={2}>
      <Text variant="display">{event.name}</Text>
      <Row gap={2} className="text-sm text-muted-foreground">
        <CalendarIcon size={16} />
        <span>{formatEventDates(event.startDate, event.endDate)}</span>
      </Row>
      {event.location ? (
        <Row gap={2} className="text-sm text-muted-foreground">
          <MapPinIcon size={16} />
          <span>{event.location}</span>
        </Row>
      ) : null}
      {event.ticketPriceCents > 0 ? (
        <Text variant="muted">{formatPrice(event.ticketPriceCents)} per ticket</Text>
      ) : null}
      {children}
    </Stack>
  );
}
