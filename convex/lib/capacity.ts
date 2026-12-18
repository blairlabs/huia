import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { freeSeats } from "@/shared/seats";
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
 * Checks whether `seats` (default `1`) can fit in the Event's Capacity, reclaiming lapsed Seat holds if needed.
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

  if (freeSeats(event) + releasedHolds >= seats) return event;

  const fresh = await reclaimLapsedHolds(ctx, event._id);

  if (!fresh) return null;

  return freeSeats(fresh) + releasedHolds >= seats ? fresh : null;
}

/** Ensures `seats` (default `1`) are available after reclaiming lapsed holds, rejecting if they do not fit or the Event is missing. */
export async function assertSeatsAvailable(
  ctx: MutationCtx,
  event: Doc<"events">,
  seats = 1,
  options: { releasedHolds?: number } = {},
): Promise<Doc<"events">> {
  const reserved = await reserveSeats(ctx, event, seats, options);

  if (!reserved) throw new ConvexError("This event is full");

  return reserved;
}
