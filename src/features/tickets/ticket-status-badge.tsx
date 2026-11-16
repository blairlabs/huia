import type { Doc } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";

export function TicketStatusBadge({ restriction }: { restriction: Doc<"tickets">["restriction"] }) {
  if (!restriction) return <Badge variant="success">Active</Badge>;

  return (
    <Badge variant={restriction.kind === "suspended" ? "warning" : "error"}>
      {restriction.kind === "suspended" ? "Suspended" : "Void"}
    </Badge>
  );
}
