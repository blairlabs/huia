import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "../notifications/notificationTriggers";

type CountedEvent = Pick<Doc<"events">, "capacity" | "registeredCount" | "heldCount">;

export function freeSeats(event: CountedEvent): number {
  return event.capacity - event.registeredCount - event.heldCount;
}

export function spotsRemaining(event: CountedEvent): number | null {
  if (event.capacity <= 0) return null;

  return Math.max(0, freeSeats(event));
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
