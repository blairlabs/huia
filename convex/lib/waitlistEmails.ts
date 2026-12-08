import { type Infer, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { isOpenStatus, isWaitlistStatus } from "@/shared/event-status";
import { isEventFull } from "@/shared/seats";
import { WAITLIST_AUDIENCE_COUNT_LIMIT } from "@/shared/limits";

export const waitlistEmailReason = v.union(
  v.literal("registration-opened"),
  v.literal("spot-opened"),
);

export type WaitlistEmailReason = Infer<typeof waitlistEmailReason>;

type WaitlistEvent = Pick<
  Doc<"events">,
  "status" | "capacity" | "registeredCount" | "heldCount" | "deletingAt"
>;

export function canJoinWaitlist(event: WaitlistEvent): boolean {
  return isWaitlistStatus(event.status) || (isOpenStatus(event.status) && isEventFull(event));
}

export function canEmailWaitlist(event: WaitlistEvent): boolean {
  return event.deletingAt === undefined && isOpenStatus(event.status) && !isEventFull(event);
}

export async function queueWaitlistEmails(
  ctx: MutationCtx,
  event: Doc<"events">,
  reason: WaitlistEmailReason,
): Promise<void> {
  if (event.waitlistCount === 0 || !canEmailWaitlist(event)) return;

  await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason,
  });
}

export async function countWaitlistEmailsToQueue(
  ctx: QueryCtx,
  event: Doc<"events">,
  countLimit = WAITLIST_AUDIENCE_COUNT_LIMIT,
): Promise<number> {
  if (event.waitlistCount === 0 || !canEmailWaitlist(event)) return 0;

  const pending = await ctx.db
    .query("waitlistEntries")
    .withIndex("by_event_and_pending_notification", (q) =>
      q.eq("eventId", event._id).eq("notificationQueuedAt", undefined).eq("notifiedAt", undefined),
    )
    .take(countLimit + 1);

  return pending.length > countLimit ? event.waitlistCount : pending.length;
}
