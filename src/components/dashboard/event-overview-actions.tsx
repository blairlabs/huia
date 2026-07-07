import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { ViewIcon, GlobeIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, buttonVariants } from "@/components/ui/button";
import { eventStatusLabel, nextEventStatuses, type EventStatus } from "@/lib/event-status";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function EventOverviewActions({
  eventId,
  publicUrl,
  status,
  isPublic,
  isOwner,
}: {
  eventId: Id<"events">;
  publicUrl: string;
  status: EventStatus;
  isPublic: boolean;
  isOwner: boolean;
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

  if (isPublic) {
    return (
      <a
        href={publicUrl}
        target="_blank"
        rel="noreferrer"
        className={cn(buttonVariants({ size: "lg" }))}
      >
        <HugeiconsIcon icon={ViewIcon} size={16} />
        View
      </a>
    );
  }

  if (!isOwner) return null;

  const [primaryTransition] = nextEventStatuses(status);
  if (!primaryTransition) return null;

  return (
    <Button
      size="lg"
      onClick={() => void transition(primaryTransition)}
      disabled={pendingStatus !== null}
    >
      <HugeiconsIcon icon={GlobeIcon} size={16} />
      {pendingStatus ? "Updating…" : `Move to ${eventStatusLabel(primaryTransition)}`}
    </Button>
  );
}
