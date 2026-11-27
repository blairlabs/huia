import type { Doc } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { TICKET_RESTRICTION_LABELS } from "@/features/tickets/ticket-restriction-labels";

type TicketRestrictionKind = Pick<NonNullable<Doc<"tickets">["restriction"]>, "kind">;

export function TicketStatusBadge({
  restriction,
}: {
  restriction: TicketRestrictionKind | null | undefined;
}) {
  if (!restriction) return <Badge variant="success">Active</Badge>;

  return (
    <Badge variant={restriction.kind === "suspended" ? "warning" : "error"}>
      {TICKET_RESTRICTION_LABELS[restriction.kind]}
    </Badge>
  );
}
