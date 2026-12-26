import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { REVENUE_CHECKOUT_READ_LIMIT } from "@/shared/limits";

const REVENUE_READ_BYTES = 8 * 1024 * 1024;

/** Completed Checkouts counted into `eventRevenue` per `countRevenueStep` transaction. */
export const REVENUE_COUNT_BATCH = 1_000;

const SWEEP_EVENT_BATCH = 100;

async function eventRevenueRow(ctx: QueryCtx, eventId: Id<"events">) {
  return await ctx.db
    .query("eventRevenue")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

function completedCreatedAfter(ctx: QueryCtx, eventId: Id<"events">, after: number) {
  return ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_status", (q) =>
      q.eq("eventId", eventId).eq("status", "completed").gt("_creationTime", after),
    );
}

function completedCreatedAt(ctx: QueryCtx, eventId: Id<"events">, at: number) {
  return ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_status", (q) =>
      q.eq("eventId", eventId).eq("status", "completed").eq("_creationTime", at),
    );
}

/**
 * Returns the sum of `amountCents` over an Event's completed Checkouts. A fully counted Event reads
 * its `eventRevenue` row alone; while the count is in progress, or before it starts, the Checkouts
 * past the counted range are scanned up to `REVENUE_CHECKOUT_READ_LIMIT`, and `capped` reports
 * that the scan stopped short.
 */
export async function eventRevenue(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<{ paidCents: number; capped: boolean }> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row && row.countedThrough === undefined) return { paidCents: row.paidCents, capped: false };

  const uncounted = await completedCreatedAfter(ctx, eventId, row?.countedThrough ?? 0).paginate({
    numItems: REVENUE_CHECKOUT_READ_LIMIT,
    cursor: null,
    maximumBytesRead: REVENUE_READ_BYTES,
  });

  return {
    paidCents: uncounted.page.reduce(
      (sum, checkout) => sum + checkout.amountCents,
      row?.paidCents ?? 0,
    ),
    capped: !uncounted.isDone,
  };
}

async function startRevenueCount(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  await ctx.db.insert("eventRevenue", { eventId, paidCents: 0, countedThrough: 0 });
  await ctx.scheduler.runAfter(0, internal.checkouts.revenue.countRevenueStep, { eventId });
}

/**
 * Records a Checkout that just became completed in its Event's `eventRevenue` total. The first
 * completion on an Event without a row starts its count instead, which includes this Checkout.
 * During a count, a Checkout past the counted range is left for the count to add.
 */
export async function countCompletedCheckout(
  ctx: MutationCtx,
  checkout: Pick<Doc<"checkoutSessions">, "eventId" | "_creationTime" | "amountCents">,
): Promise<void> {
  const row = await eventRevenueRow(ctx, checkout.eventId);

  if (!row) return await startRevenueCount(ctx, checkout.eventId);

  const counted = row.countedThrough === undefined || checkout._creationTime <= row.countedThrough;

  if (counted && checkout.amountCents !== 0) {
    await ctx.db.patch("eventRevenue", row._id, {
      paidCents: row.paidCents + checkout.amountCents,
    });
  }
}

/** Deletes an Event's `eventRevenue` row, if it has one, as part of deleting the Event. */
export async function deleteEventRevenue(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) await ctx.db.delete("eventRevenue", row._id);
}

/**
 * Adds the next `REVENUE_COUNT_BATCH` completed Checkouts past an Event's counted range to its
 * `eventRevenue` total and schedules itself for the rest, clearing `countedThrough` once none are
 * left. Checkouts created at the same instant as the page's last one are read again together, so
 * a page never splits them.
 */
export const countRevenueStep = internalMutation({
  args: { eventId: v.id("events") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const row = await eventRevenueRow(ctx, eventId);

    if (row?.countedThrough === undefined) return null;

    const page = await completedCreatedAfter(ctx, eventId, row.countedThrough).take(
      REVENUE_COUNT_BATCH,
    );

    const last = page.at(-1);

    if (!last) {
      await ctx.db.patch("eventRevenue", row._id, { countedThrough: undefined });

      return null;
    }

    let paidCents = row.paidCents;

    for (const checkout of page) {
      if (checkout._creationTime < last._creationTime) paidCents += checkout.amountCents;
    }

    for await (const checkout of completedCreatedAt(ctx, eventId, last._creationTime)) {
      paidCents += checkout.amountCents;
    }

    await ctx.db.patch("eventRevenue", row._id, {
      paidCents,
      countedThrough: last._creationTime,
    });
    await ctx.scheduler.runAfter(0, internal.checkouts.revenue.countRevenueStep, { eventId });

    return null;
  },
});

/**
 * Starts the revenue count of every Event that has no `eventRevenue` row, a page of Events at a
 * time, then records an `eventRevenueSweeps` row so later runs stop at once. The cron runs it, so
 * Events whose Checkouts predate `eventRevenue` are counted without a manual step.
 */
export const sweepUncountedEvents = internalMutation({
  args: { cursor: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    if (await ctx.db.query("eventRevenueSweeps").first()) return null;

    const { page, isDone, continueCursor } = await ctx.db
      .query("events")
      .paginate({ numItems: SWEEP_EVENT_BATCH, cursor: cursor ?? null });

    for (const event of page) {
      if (!(await eventRevenueRow(ctx, event._id))) await startRevenueCount(ctx, event._id);
    }

    if (isDone) {
      await ctx.db.insert("eventRevenueSweeps", { finishedAt: Date.now() });
    } else {
      await ctx.scheduler.runAfter(0, internal.checkouts.revenue.sweepUncountedEvents, {
        cursor: continueCursor,
      });
    }

    return null;
  },
});
