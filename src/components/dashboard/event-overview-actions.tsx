import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { ViewIcon, GlobeIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, buttonVariants } from "@/components/ui/button";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function EventOverviewActions({
  eventId,
  publicUrl,
  isPublished,
  isOwner,
}: {
  eventId: Id<"events">;
  publicUrl: string;
  isPublished: boolean;
  isOwner: boolean;
}) {
  const setPublished = useMutation(api.events.setPublished);
  const [publishPending, setPublishPending] = useState(false);

  async function publish() {
    setPublishPending(true);
    try {
      await setPublished({ eventId, published: true });
      toast.success("Event published");
    } catch (err) {
      toastError(err, "Could not publish event");
    } finally {
      setPublishPending(false);
    }
  }

  if (isPublished) {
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

  return (
    <Button size="lg" onClick={publish} disabled={publishPending}>
      <HugeiconsIcon icon={GlobeIcon} size={16} />
      {publishPending ? "Publishing…" : "Publish"}
    </Button>
  );
}
