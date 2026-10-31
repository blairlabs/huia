import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { ViewIcon, GlobeIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, buttonVariants } from "@/components/ui/button";
import { Row } from "@/components/layout";
import { nextEventStatuses, type EventStatus } from "@/shared/event-status";
import { eventStatusLabel } from "@/features/events/event-status";
import { DuplicateEventDialog } from "@/features/events/duplicate-event-dialog";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function EventOverviewActions({
  eventId,
  eventName,
  publicUrl,
  status,
  isPublic,
  isAdmin,
}: {
  eventId: Id<"events">;
  eventName: string;
  publicUrl: string;
  status: EventStatus;
  isPublic: boolean;
  isAdmin: boolean;
}) {
  const setStatus = useMutation(api.events.setStatus);
  const [pendingStatus, setPendingStatus] = useState<EventStatus | null>(null);

  async function transition(nextStatus: EventStatus) {
    setPendingStatus(nextStatus);

    try {
      await setStatus({ eventId, status: nextStatus });
      toast.success("Event status updated");
    } catch (err) {
      toastError(err, "Could not update event status");
    } finally {
      setPendingStatus(null);
    }
  }

  const [primaryTransition] = nextEventStatuses(status);
  const showView = isPublic;
  const showTransition = isAdmin && primaryTransition !== undefined;

  if (!showView && !showTransition && !isAdmin) return null;

  return (
    <Row gap={2} className="flex-wrap justify-end">
      {isAdmin ? <DuplicateEventDialog eventId={eventId} eventName={eventName} /> : null}
      {showView ? (
        <a
          href={publicUrl}
          target="_blank"
          rel="noreferrer"
          className={cn(buttonVariants({ size: "lg" }))}
        >
          <HugeiconsIcon icon={ViewIcon} size={16} />
          View
        </a>
      ) : null}
      {showTransition && primaryTransition ? (
        <Button
          size="lg"
          onClick={() => void transition(primaryTransition)}
          disabled={pendingStatus !== null}
        >
          <HugeiconsIcon icon={GlobeIcon} size={16} />
          {pendingStatus ? "Updating…" : `Move to ${eventStatusLabel(primaryTransition)}`}
        </Button>
      ) : null}
    </Row>
  );
}
