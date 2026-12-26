import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { notifyCapacityChange } from "@/convex/lib/capacityChange";
import { isEventFull } from "@/shared/seats";
import { addRegistrationCounts, withRegistrationCounts } from "@/convex/lib/registrationCounts";

async function changeHeldCount(
  ctx: MutationCtx,
  eventId: Id<"events">,
  delta: 1 | -1,
): Promise<void> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return;

  const counted = await withRegistrationCounts(ctx, event);

  if (counted.heldCount + delta < 0) return;

  const wasFull = isEventFull(counted);

  await addRegistrationCounts(ctx, event._id, { heldCount: delta });
  await notifyCapacityChange(ctx, event, wasFull);
}

/**
 * Increments an Event's Seat hold count by one and triggers Capacity-change notifications if the
 * Event became Full.
 */
export async function holdSeat(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  await changeHeldCount(ctx, eventId, 1);
}

/**
 * Decrements an Event's Seat hold count by one (no-op if already zero) and triggers Capacity-change
 * notifications and Waitlist emails if the Event is no longer Full.
 */
export async function releaseSeat(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  await changeHeldCount(ctx, eventId, -1);
}
