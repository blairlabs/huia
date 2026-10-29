import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { releaseDiscountUseById } from "../discountCodes";
import { MAX_EVENT_CAPACITY } from "@/shared/limits";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "../notifications/notificationTriggers";

export const MAX_PENDING_CHECKOUTS_PER_EMAIL = 5;

const LAPSED_HOLD_RECLAIM_LIMIT = 20;

type CountedEvent = Pick<Doc<"events">, "capacity" | "registeredCount" | "heldCount">;

export function validateCapacity(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > MAX_EVENT_CAPACITY) {
    throw new ConvexError(
      `Capacity must be 0 (unlimited) or a whole number from 1 to ${MAX_EVENT_CAPACITY}`,
    );
  }

  return value;
}

export function spotsRemaining(event: CountedEvent): number | null {
  if (event.capacity <= 0) return null;

  return Math.max(0, freeSeats(event));
}

function freeSeats(event: CountedEvent): number {
  return event.capacity - event.registeredCount - event.heldCount;
}

export function isEventFull(event: CountedEvent): boolean {
  return event.capacity > 0 && freeSeats(event) <= 0;
}

async function notifyCapacityChange(
  ctx: MutationCtx,
  eventId: Id<"events">,
  wasFull: boolean,
): Promise<void> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return;

  const isFull = isEventFull(event);

  if (wasFull === isFull) return;

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind: isFull ? "event.full" : "event.space_available",
    event,
    url: eventDashboardUrl(event._id, "participants"),
  });
}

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

export async function holdSeat(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return;

  const wasFull = isEventFull(event);

  await ctx.db.patch("events", event._id, {
    heldCount: event.heldCount + 1,
    updatedAt: Date.now(),
  });

  await notifyCapacityChange(ctx, event._id, wasFull);
}

export async function releaseSeat(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const event = await ctx.db.get("events", eventId);

  if (!event || event.heldCount <= 0) return;

  const wasFull = isEventFull(event);

  await ctx.db.patch("events", event._id, {
    heldCount: event.heldCount - 1,
    updatedAt: Date.now(),
  });

  await notifyCapacityChange(ctx, event._id, wasFull);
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
