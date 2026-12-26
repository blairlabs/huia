import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";

async function eventRevenueRow(ctx: QueryCtx, eventId: Id<"events">) {
  return await ctx.db
    .query("eventRevenue")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

/** Returns the sum of `amountCents` over an Event's completed Checkouts, reading one `eventRevenue` row; an Event with no row has taken no money. */
export async function eventPaidCents(ctx: QueryCtx, eventId: Id<"events">): Promise<number> {
  return (await eventRevenueRow(ctx, eventId))?.paidCents ?? 0;
}

/** Adds `amountCents` to an Event's `eventRevenue` total, creating the row on its first paid Checkout; a zero amount writes nothing. */
export async function addEventRevenue(
  ctx: MutationCtx,
  eventId: Id<"events">,
  amountCents: number,
): Promise<void> {
  if (amountCents === 0) return;

  const row = await eventRevenueRow(ctx, eventId);

  if (row) {
    await ctx.db.patch("eventRevenue", row._id, { paidCents: row.paidCents + amountCents });
  } else {
    await ctx.db.insert("eventRevenue", { eventId, paidCents: amountCents });
  }
}

/** Deletes an Event's `eventRevenue` row, if it has one, as part of deleting the Event. */
export async function deleteEventRevenue(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) await ctx.db.delete("eventRevenue", row._id);
}

/**
 * Recomputes every Event's `eventRevenue` total from its completed Checkouts, one Event per
 * transaction, scheduling itself for the next Event. A deployment whose Checkouts predate the
 * `eventRevenue` table runs it once before release: `npx convex run checkouts/revenue:backfillEventRevenue`.
 * It is safe to run again, and safe while Checkouts complete, because each Event's scan and write
 * share one transaction. That transaction reads all of one Event's completed Checkouts, so an Event
 * with more than about 15,000 of them exceeds Convex's per-transaction read limit.
 */
export const backfillEventRevenue = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const { page, isDone, continueCursor } = await ctx.db
      .query("events")
      .paginate({ numItems: 1, cursor: cursor ?? null });

    for (const event of page) {
      let paidCents = 0;

      const completed = ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_status", (q) =>
          q.eq("eventId", event._id).eq("status", "completed"),
        );

      for await (const checkout of completed) paidCents += checkout.amountCents;

      const row = await eventRevenueRow(ctx, event._id);

      if (row) await ctx.db.patch("eventRevenue", row._id, { paidCents });
      else await addEventRevenue(ctx, event._id, paidCents);
    }

    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.checkouts.revenue.backfillEventRevenue, {
        cursor: continueCursor,
      });
    }

    return null;
  },
});
