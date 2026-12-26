import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { REVENUE_CHECKOUT_READ_LIMIT, REVENUE_START_READ_LIMIT } from "@/shared/limits";

const REVENUE_READ_BYTES = 8 * 1024 * 1024;

/** Read budget kept free past the scan, which can overshoot its byte limit by one document of up to 1 MiB. */
const REVENUE_READ_RESERVE_BYTES = 2 * 1024 * 1024;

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
 * An Event without a stored total is scanned up to `REVENUE_CHECKOUT_READ_LIMIT`, and `capped`
 * reports that the scan stopped short.
 */
export async function eventRevenue(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<{ paidCents: number; capped: boolean }> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row && row.paidCents !== null) return { paidCents: row.paidCents, capped: false };

  return await sumCompletedCheckouts(ctx, eventId, REVENUE_CHECKOUT_READ_LIMIT);
}

/** Starts a new Event's `eventRevenue` total at zero, in the transaction that inserts the Event. */
export async function startEventRevenue(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  await ctx.db.insert("eventRevenue", { eventId, paidCents: 0 });
}

/**
 * Adds a Checkout to its Event's `eventRevenue` total. Call it once, in the transaction that made
 * the Checkout completed and after that write: an Event older than these totals has no row, and gets
 * one from a scan of its completed Checkouts, which includes this one. An Event too large for that
 * scan gets `null` as its total, so later completions don't repeat it. A transaction that has already
 * read too much to fit the scan leaves the row to the next completion.
 */
export async function countCompletedCheckout(
  ctx: MutationCtx,
  { eventId, amountCents }: Pick<Doc<"checkoutSessions">, "eventId" | "amountCents">,
): Promise<void> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) {
    if (row.paidCents !== null) {
      await ctx.db.patch("eventRevenue", row._id, { paidCents: row.paidCents + amountCents });
    }

    return;
  }

  const { bytesRead } = await ctx.meta.getTransactionMetrics();

  if (bytesRead.remaining < REVENUE_READ_BYTES + REVENUE_READ_RESERVE_BYTES) return;

  const { paidCents, capped } = await sumCompletedCheckouts(ctx, eventId, REVENUE_START_READ_LIMIT);

  await ctx.db.insert("eventRevenue", { eventId, paidCents: capped ? null : paidCents });
}

/** Deletes an Event's `eventRevenue` row, if it has one, as part of deleting the Event. */
export async function deleteEventRevenue(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) await ctx.db.delete("eventRevenue", row._id);
}
