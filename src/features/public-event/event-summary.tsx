import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { PolicyLink } from "@/components/public/policy-links";
import { formatEventDates, formatPrice } from "@/lib/format";
import type { PublicEvent } from "@/features/public-event/use-public-event";

export function EventSummary({
  event,
  org,
  children,
}: {
  event: PublicEvent["event"];
  org: PublicEvent["org"];
  children?: ReactNode;
}) {
  return (
    <Stack gap={2}>
      <Text variant="display">{event.name}</Text>
      <Row gap={2} className="text-sm text-muted-foreground">
        <HugeiconsIcon icon={Calendar03Icon} size={16} />
        <span>{formatEventDates(event.startDate, event.endDate)}</span>
      </Row>
      {event.location ? (
        <Row gap={2} className="text-sm text-muted-foreground">
          <HugeiconsIcon icon={Location01Icon} size={16} />
          <span>{event.location}</span>
        </Row>
      ) : null}
      {event.ticketPriceCents > 0 ? (
        <Text variant="muted">
          {formatPrice(event.ticketPriceCents)} per ticket
          {org.refundPolicyUrl ? (
            <>
              {" · "}
              <PolicyLink href={org.refundPolicyUrl}>Refund policy</PolicyLink>
            </>
          ) : null}
        </Text>
      ) : null}
      {children}
    </Stack>
  );
}
