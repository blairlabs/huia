import type { Doc } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { queueWaitlistEmails } from "@/convex/lib/waitlistEmails";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { isEventFull } from "@/shared/seats";

export async function notifyCapacityChange(
  ctx: MutationCtx,
  event: Doc<"events">,
  wasFull: boolean,
): Promise<void> {
  if (event.deletingAt !== undefined) return;
  const isFull = isEventFull(event);

  if (wasFull === isFull) return;

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind: isFull ? "event.full" : "event.space_available",
    event,
    url: eventDashboardUrl(event._id, "participants"),
  });

  if (!isFull) await queueWaitlistEmails(ctx, event, "spot-opened");
}
