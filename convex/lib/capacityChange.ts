import type { Doc } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { queueWaitlistEmails } from "@/convex/lib/waitlistEmails";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { isEventFull } from "@/shared/seats";

/**
 * Schedules a Full or space-available Notification when an Event's Full status changes from `wasFull`,
 * and queues Waitlist emails when seats open up on an Open Event; ignores Events being deleted.
 */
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
