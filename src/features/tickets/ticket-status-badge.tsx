import type { Doc } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";

type TicketRestrictionKind = Pick<NonNullable<Doc<"tickets">["restriction"]>, "kind">;

export function TicketStatusBadge({
  restriction,
}: {
  restriction: TicketRestrictionKind | null | undefined;
}) {
  if (!restriction) return <Badge variant="success">Active</Badge>;

  return (
    <Badge variant={restriction.kind === "suspended" ? "warning" : "error"}>
      {restriction.kind === "suspended" ? "Suspended" : "Void"}
    </Badge>
  );
}
