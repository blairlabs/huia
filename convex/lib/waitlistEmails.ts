import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { isOpenStatus, isWaitlistStatus } from "@/shared/event-status";
import { isEventFull } from "@/shared/seats";
import { WAITLIST_EMAIL_COUNT_LIMIT } from "@/shared/limits";
import { paginator } from "convex-helpers/server/pagination";
import schema from "@/convex/schema";
import { withRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { RegistrationCounts } from "@/convex/lib/registrationCounts";
import { waitlistEmailReasonValidator } from "@/convex/tables/events";

/** Convex validator for why a Waitlist notification batch was triggered (`registration-opened` or `spot-opened`). */
export const waitlistEmailReason = waitlistEmailReasonValidator;

/** Reason a Waitlist notification batch was queued, inferred from `waitlistEmailReason`. */
export type WaitlistEmailReason = Infer<typeof waitlistEmailReason>;

/** Fields of one batch of queued Waitlist Entries to email, and where the sweep that queued it goes on. */
const notificationBatchFields = {
  eventId: v.id("events"),
  reason: waitlistEmailReason,
  entryIds: v.array(v.id("waitlistEntries")),
  notificationQueuedAt: v.number(),
  /** 1 for the first try; a batch that stalls is tried again with the next number. */
  attempt: v.number(),
  /** Cursor for the sweep's next batch, or `null` when no batch follows this one. */
  nextCursor: v.union(v.string(), v.null()),
  /** Exclusive lower bound on `notifiedAt` for follow-up sweeps, skipping entries already visited for this opening. */
  toldAfter: v.optional(v.number()),
  /** `openedAt` of the opening a follow-up sweep belongs to, so a superseded continuation stops. */
  forOpenedAt: v.optional(v.number()),
};

/** Convex validator for one batch of queued Waitlist Entries to email. */
export const notificationBatch = v.object(notificationBatchFields);

/** One batch of queued Waitlist Entries to email, inferred from `notificationBatch`. */
export type NotificationBatch = Infer<typeof notificationBatch>;

/** Arguments of `sendWaitlistOpenBatch`: the batch, and the scheduled `resumeNotificationBatch` that takes over if the action never finishes it. */
export const notificationBatchSend = v.object({
  ...notificationBatchFields,
  resumeJobId: v.id("_scheduled_functions"),
});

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

/** Shortest time between two opening emails to the same Waitlist Entry. */
export const WAITLIST_EMAIL_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Record that an Event opened to its Waitlist, by opening Registration or no longer being Full, and start telling everyone on it.
 *
 * Call it once per opening: people told before the recorded time are owed another email. To continue an opening that was already recorded, call `queueWaitlistEmails`.
 */
export async function tellWaitlistOfOpening(
  ctx: MutationCtx,
  event: Doc<"events">,
  reason: WaitlistEmailReason,
): Promise<void> {
  if (!(await queueWaitlistEmails(ctx, event, reason))) return;

  const opening = await readWaitlistOpening(ctx, event._id);
  const openedAt = opening ? Math.max(Date.now(), opening.openedAt + 1) : Date.now();

  if (opening?.followUpJobId) {
    const existingFollowUp = await ctx.db.system.get("_scheduled_functions", opening.followUpJobId);

    if (existingFollowUp?.state.kind === "pending") {
      await ctx.scheduler.cancel(opening.followUpJobId);
    }
  }

  if (opening) {
    await ctx.db.patch("waitlistOpenings", opening._id, {
      openedAt,
      reason,
      followUpAt: undefined,
      followUpJobId: undefined,
    });
  } else {
    await ctx.db.insert("waitlistOpenings", { eventId: event._id, openedAt, reason });
  }
}

/** Read an Event's last recorded opening to its Waitlist, or `null` when it has had none. */
export async function readWaitlistOpening(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"waitlistOpenings"> | null> {
  return await ctx.db
    .query("waitlistOpenings")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

/**
 * Query an Event's Waitlist Entries that are not queued and were never told, or last told at or before `toldBy`: never-told ones first in the order they joined, then the longest untold.
 *
 * When `toldAfter` is set, excludes `undefined` and entries told at or before `toldAfter`, so a follow-up sweep visits only entries whose cooldown expired since the previous sweep.
 *
 * It uses `paginator`, whose cursors stay valid when `toldBy` changes between pages; Convex's own refuse a changed query.
 */
export function waitlistEntriesToldBy(
  ctx: QueryCtx,
  eventId: Id<"events">,
  toldBy: number,
  toldAfter?: number,
) {
  return paginator(ctx.db, schema)
    .query("waitlistEntries")
    .withIndex("by_event_and_pending_notification", (q) => {
      const base = q.eq("eventId", eventId).eq("notificationQueuedAt", undefined);

      return toldAfter === undefined
        ? base.lte("notifiedAt", toldBy)
        : base.gt("notifiedAt", toldAfter).lte("notifiedAt", toldBy);
    });
}

/**
 * Schedule a Waitlist notification batch immediately if the Event has Waitlist Entries and `canEmailWaitlist` is true.
 *
 * @returns Whether a batch was scheduled.
 */
export async function queueWaitlistEmails(
  ctx: MutationCtx,
  event: Doc<"events">,
  reason: WaitlistEmailReason,
): Promise<boolean> {
  const counted = await withRegistrationCounts(ctx, event);

  if (counted.waitlistCount === 0 || !canEmailWaitlist(counted)) return false;

  await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason,
  });

  return true;
}

/** Count Waitlist Entries an opening at `now` emails at once (not queued, nor told within `WAITLIST_EMAIL_INTERVAL_MS`), falling back to the whole Waitlist count if eligible entries exceed `countLimit`. */
export async function countWaitlistEmailsToQueue(
  ctx: QueryCtx,
  event: Doc<"events">,
  now: number,
  countLimit = WAITLIST_EMAIL_COUNT_LIMIT,
): Promise<number> {
  const counted = await withRegistrationCounts(ctx, event);

  if (counted.waitlistCount === 0 || !canEmailWaitlist(counted)) return 0;

  const pending = await waitlistEntriesToldBy(
    ctx,
    event._id,
    now - WAITLIST_EMAIL_INTERVAL_MS,
  ).take(countLimit + 1);

  return pending.length > countLimit ? counted.waitlistCount : pending.length;
}
