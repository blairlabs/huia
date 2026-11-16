import { type Infer, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { isAcceptingRegistrations, isWaitlistStatus } from "@/shared/event-status";
import { isEventFull } from "@/shared/seats";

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
  return (
    isWaitlistStatus(event.status) || (isAcceptingRegistrations(event.status) && isEventFull(event))
  );
}

export function canEmailWaitlist(event: WaitlistEvent): boolean {
  return (
    event.deletingAt === undefined && isAcceptingRegistrations(event.status) && !isEventFull(event)
  );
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
