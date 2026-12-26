import type { Doc } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { queueWaitlistEmails } from "@/convex/lib/waitlistEmails";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { readIsEventFull } from "@/convex/lib/registrationCounts";

/**
 * Schedules a Full or space-available Notification when an Event's Full status, read from its stored counts, changes from `wasFull`,
 * and queues Waitlist emails when seats open up on an Open Event; ignores Events being deleted.
 */
export async function notifyCapacityChange(
  ctx: MutationCtx,
  event: Doc<"events">,
  wasFull: boolean,
): Promise<void> {
  if (event.deletingAt !== undefined) return;
  const isFull = await readIsEventFull(ctx, event);

  if (wasFull === isFull) return;

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind: isFull ? "event.full" : "event.space_available",
    event,
    url: eventDashboardUrl(event._id, "participants"),
  });

  if (!isFull) await queueWaitlistEmails(ctx, event, "spot-opened");
}
