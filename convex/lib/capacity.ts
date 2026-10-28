// Event capacity and the seats held by paid checkouts. Every registration path
// (free, checkout, discount to free, CSV import, late payment) goes through
// these helpers inside a Convex mutation, so two concurrent registrations for
// the last place conflict at the event document and Convex retries one of them.
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { releaseDiscountUseById } from "../discountCodes";
import { MAX_EVENT_CAPACITY } from "./limits";

/** Live pending checkouts one email may keep per Event. */
export const MAX_PENDING_CHECKOUTS_PER_EMAIL = 5;

// Enough to reclaim the lapsed holds that usually explain a "full" Event
// without reading an unbounded backlog; the sweep handles the rest.
const LAPSED_HOLD_RECLAIM_LIMIT = 20;

type CountedEvent = Pick<Doc<"events">, "capacity" | "registeredCount" | "heldCount">;

/** A Capacity is 0 (unlimited) or a whole number from 1 to MAX_EVENT_CAPACITY. */
export function validateCapacity(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > MAX_EVENT_CAPACITY) {
    throw new ConvexError(
      `Capacity must be 0 (unlimited) or a whole number from 1 to ${MAX_EVENT_CAPACITY}`,
    );
  }

  return value;
}

/** Seats left for a new Registration, or null when the Event is unlimited. */
export function spotsRemaining(event: CountedEvent): number | null {
  if (event.capacity <= 0) return null;

  return Math.max(0, freeSeats(event));
}

// Unclamped, so an Event whose holds oversubscribed it reads as full rather
// than as having room. Callers comparing against a seat count use this.
function freeSeats(event: CountedEvent): number {
  return event.capacity - event.registeredCount - event.heldCount;
}

/**
 * Seats a public page may advertise: a query cannot release a lapsed hold, so
 * count up to the reclaim bound of them as free again. Skips unlimited Events
 * and Events already advertising seats; `Date.now()` makes the query's cache
 * coarse (it re-runs on writes, not time), which is fine for "spots left".
 */
export async function publicSpotsRemaining(
  ctx: QueryCtx,
  event: CountedEvent & { _id: Id<"events"> },
): Promise<number | null> {
  const remaining = spotsRemaining(event);

  // Unlimited, or already advertising free seats: no read needed.
  if (remaining === null || remaining > 0) return remaining;

  const lapsed = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_status_and_expiry", (q) =>
      q.eq("eventId", event._id).eq("status", "pending").lt("expiresAt", Date.now()),
    )
    .take(LAPSED_HOLD_RECLAIM_LIMIT);

  return Math.max(0, freeSeats(event) + lapsed.filter((checkout) => checkout.seatHeld).length);
}

/** Expires a pending checkout, releasing its discount and seat holds. Re-reads
 * the row, so expiring an already-expired checkout in the same mutation
 * releases nothing twice. */
export async function expirePendingCheckout(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  now: number,
): Promise<void> {
  const fresh = await ctx.db.get("checkoutSessions", checkout._id);

  if (!fresh || fresh.status !== "pending") return;

  if (fresh.discountUseReserved && fresh.discountCodeId) {
    await releaseDiscountUseById(ctx, fresh.discountCodeId);
  }

  await ctx.db.patch("checkoutSessions", fresh._id, {
    status: "expired",
    discountUseReserved: false,
    seatHeld: false,
    updatedAt: now,
  });

  if (fresh.seatHeld) await releaseSeat(ctx, fresh.eventId);
}

/** Adds one held seat to an Event. Callers insert the holding checkout too. */
export async function holdSeat(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return;

  await ctx.db.patch("events", event._id, {
    heldCount: event.heldCount + 1,
    updatedAt: Date.now(),
  });
}

/** Gives back one held seat. Never drives the count below zero. */
export async function releaseSeat(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const event = await ctx.db.get("events", eventId);

  if (!event || event.heldCount <= 0) return;

  await ctx.db.patch("events", event._id, {
    heldCount: event.heldCount - 1,
    updatedAt: Date.now(),
  });
}

// Local expiry is later than the Stripe session's, so a hold whose expiresAt
// has passed can no longer be paid for. Expiring it here, before declaring the
// Event full, frees seats the 15-minute sweep has not reached yet. Mutation-only:
// queries use publicSpotsRemaining instead, which cannot write.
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

/** Reserves places at an Event, or returns null when it is full. Reclaims
 * lapsed holds first; `releasedHolds` are holds this mutation is about to
 * expire. Returns a fresh doc, safe to patch counters from. */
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

/** Like reserveSeats, but throws the copy the public registration flow shows. */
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
