import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { freeSeats } from "@/shared/seats";
import { withRegistrationCounts } from "@/convex/lib/registrationCounts";
import { applyCheckoutEventById } from "@/convex/checkouts/transitions";

/** Maximum concurrent pending Checkouts for one email address on an Event that allows multiple Registrations per email. */
export const MAX_PENDING_CHECKOUTS_PER_EMAIL = 5;

const LAPSED_HOLD_RECLAIM_LIMIT = 20;

/**
 * Expires up to 20 overdue pending Checkouts for `eventId` to release their Seat holds,
 * then returns the refreshed Event document or `null` if deleted.
 */
export async function reclaimLapsedHolds(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const now = Date.now();

  const lapsed = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_status_and_expiry", (q) =>
      q.eq("eventId", eventId).eq("status", "pending").lt("expiresAt", now),
    )
    .take(LAPSED_HOLD_RECLAIM_LIMIT);

  for (const checkout of lapsed) {
    await applyCheckoutEventById(ctx, checkout._id, { type: "checkout-expired", now });
  }

  return await ctx.db.get("events", eventId);
}

/**
 * Checks whether `seats` (default `1`) can fit in the Event's Capacity, reading its `eventRegistrationCounts` rows and reclaiming lapsed Seat holds if needed.
 * The read puts the rows in the caller's read set, so a concurrent Registration or Seat hold on the Event makes Convex retry the caller, and seats are never oversold.
 * Returns the Event document when they fit (always for unlimited Capacity), or `null` when they do not or the Event is missing.
 */
export async function reserveSeats(
  ctx: MutationCtx,
  event: Doc<"events">,
  seats = 1,
  options: { releasedHolds?: number } = {},
): Promise<Doc<"events"> | null> {
  if (event.capacity <= 0) return event;

  const releasedHolds = options.releasedHolds ?? 0;

  if (freeSeats(await withRegistrationCounts(ctx, event)) + releasedHolds >= seats) return event;

  const fresh = await reclaimLapsedHolds(ctx, event._id);

  if (!fresh) return null;

  return freeSeats(await withRegistrationCounts(ctx, fresh)) + releasedHolds >= seats
    ? fresh
    : null;
}
