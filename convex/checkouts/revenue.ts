import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { REVENUE_CHECKOUT_READ_LIMIT, REVENUE_START_READ_LIMIT } from "@/shared/limits";

const REVENUE_READ_BYTES = 8 * 1024 * 1024;

async function eventRevenueRow(ctx: QueryCtx, eventId: Id<"events">) {
  return await ctx.db
    .query("eventRevenue")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

async function sumCompletedCheckouts(ctx: QueryCtx, eventId: Id<"events">, limit: number) {
  const completed = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "completed"))
    .paginate({ numItems: limit, cursor: null, maximumBytesRead: REVENUE_READ_BYTES });

  return {
    paidCents: completed.page.reduce((sum, checkout) => sum + checkout.amountCents, 0),
    capped: !completed.isDone,
  };
}

/**
 * Returns the sum of `amountCents` over an Event's completed Checkouts from its `eventRevenue` row.
 * An Event without a row is scanned up to `REVENUE_CHECKOUT_READ_LIMIT`, and `capped` reports that
 * the scan stopped short.
 */
export async function eventRevenue(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<{ paidCents: number; capped: boolean }> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) return { paidCents: row.paidCents, capped: false };

  return await sumCompletedCheckouts(ctx, eventId, REVENUE_CHECKOUT_READ_LIMIT);
}

/**
 * Adds a Checkout to its Event's `eventRevenue` total. Call it once, in the transaction that made
 * the Checkout completed and after that write: an Event without a row gets one from a scan of its
 * completed Checkouts, which includes this one. An Event too large for that scan gets no row.
 */
export async function countCompletedCheckout(
  ctx: MutationCtx,
  { eventId, amountCents }: Pick<Doc<"checkoutSessions">, "eventId" | "amountCents">,
): Promise<void> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) {
    await ctx.db.patch("eventRevenue", row._id, { paidCents: row.paidCents + amountCents });

    return;
  }

  const { paidCents, capped } = await sumCompletedCheckouts(ctx, eventId, REVENUE_START_READ_LIMIT);

  if (!capped) await ctx.db.insert("eventRevenue", { eventId, paidCents });
}

/** Deletes an Event's `eventRevenue` row, if it has one, as part of deleting the Event. */
export async function deleteEventRevenue(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) await ctx.db.delete("eventRevenue", row._id);
}
