import { Link } from "@tanstack/react-router";
import { EyeIcon } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/layout";
import { DuplicateEventDialog } from "@/features/events/duplicate-event-dialog";

export function EventOverviewActions({
  eventId,
  eventName,
  publicUrl,
  isPublic,
  isAdmin,
}: {
  eventId: Id<"events">;
  eventName: string;
  publicUrl: string;
  isPublic: boolean;
  isAdmin: boolean;
}) {
  if (!isPublic && !isAdmin) return null;

  return (
    <Row gap={2} className="flex-wrap justify-end">
      {isAdmin ? <DuplicateEventDialog eventId={eventId} eventName={eventName} /> : null}
      {isPublic ? (
        <Button render={<Link to={publicUrl} target="_blank" rel="noreferrer" />}>
          <EyeIcon size={16} />
          View
        </Button>
      ) : null}
    </Row>
  );
}
