import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { isOpenStatus, isWaitlistStatus } from "@/shared/event-status";
import { isEventFull } from "@/shared/seats";
import { WAITLIST_EMAIL_COUNT_LIMIT } from "@/shared/limits";
import { withRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { RegistrationCounts } from "@/convex/lib/registrationCounts";

/** Convex validator for why a Waitlist notification batch was triggered (`registration-opened` or `spot-opened`). */
export const waitlistEmailReason = v.union(
  v.literal("registration-opened"),
  v.literal("spot-opened"),
);

/** Reason a Waitlist notification batch was queued, inferred from `waitlistEmailReason`. */
export type WaitlistEmailReason = Infer<typeof waitlistEmailReason>;

type WaitlistEvent = Pick<Doc<"events">, "status" | "capacity" | "deletingAt"> &
  Pick<RegistrationCounts, "registeredCount" | "heldCount">;

/** Report whether an Event currently accepts new Waitlist Entries (Waitlist status, or Open and Full). */
export function canJoinWaitlist(event: WaitlistEvent): boolean {
  return isWaitlistStatus(event.status) || (isOpenStatus(event.status) && isEventFull(event));
}

/** Report whether an Event can notify its Waitlist (not deleting, Open status, and not Full). */
export function canEmailWaitlist(event: WaitlistEvent): boolean {
  return event.deletingAt === undefined && isOpenStatus(event.status) && !isEventFull(event);
}

/** Schedule a Waitlist notification batch immediately if the Event has Waitlist Entries and `canEmailWaitlist` is true. */
export async function queueWaitlistEmails(
  ctx: MutationCtx,
  event: Doc<"events">,
  reason: WaitlistEmailReason,
): Promise<void> {
  const counted = await withRegistrationCounts(ctx, event);

  if (counted.waitlistCount === 0 || !canEmailWaitlist(counted)) return;

  await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason,
  });
}

/** Count Waitlist Entries eligible for notification (neither queued nor notified), falling back to the whole Waitlist count if eligible entries exceed `countLimit`. */
export async function countWaitlistEmailsToQueue(
  ctx: QueryCtx,
  event: Doc<"events">,
  countLimit = WAITLIST_EMAIL_COUNT_LIMIT,
): Promise<number> {
  const counted = await withRegistrationCounts(ctx, event);

  if (counted.waitlistCount === 0 || !canEmailWaitlist(counted)) return 0;

  const pending = await ctx.db
    .query("waitlistEntries")
    .withIndex("by_event_and_pending_notification", (q) =>
      q.eq("eventId", event._id).eq("notificationQueuedAt", undefined).eq("notifiedAt", undefined),
    )
    .take(countLimit + 1);

  return pending.length > countLimit ? counted.waitlistCount : pending.length;
}
