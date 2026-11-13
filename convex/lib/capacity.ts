import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { freeSeats } from "../checkouts/seat-hold";
import { applyCheckoutEvent } from "../checkouts/transitions";

export { holdSeat, isEventFull, releaseSeat, spotsRemaining } from "../checkouts/seat-hold";

export const MAX_PENDING_CHECKOUTS_PER_EMAIL = 5;

const LAPSED_HOLD_RECLAIM_LIMIT = 20;

export async function expirePendingCheckout(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  now: number,
): Promise<void> {
  const fresh = await ctx.db.get("checkoutSessions", checkout._id);

  if (!fresh) return;

  await applyCheckoutEvent(ctx, fresh, { type: "checkout-expired", now });
}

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

  for (const checkout of lapsed) await expirePendingCheckout(ctx, checkout, now);

  return await ctx.db.get("events", eventId);
}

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
