import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { REVENUE_CHECKOUT_READ_LIMIT, REVENUE_START_READ_LIMIT } from "@/shared/limits";

const REVENUE_READ_BYTES = 8 * 1024 * 1024;

/** Read budget kept free past the scan, which can overshoot its byte limit by one document of up to 1 MiB. */
const REVENUE_READ_RESERVE_BYTES = 2 * 1024 * 1024;

/**
 * What the Organisation kept of a Checkout's payment: what was paid, less its refunds and the
 * Payment disputes the buyer won. It is never below zero, so money that was both refunded and
 * disputed comes off once. Event revenue is the sum of this over completed Checkouts.
 */
export function keptCents({
  amountCents,
  lostDisputeCents = 0,
  refundedCents = 0,
}: Pick<Doc<"checkoutSessions">, "amountCents" | "lostDisputeCents" | "refundedCents">): number {
  return Math.max(0, amountCents - lostDisputeCents - refundedCents);
}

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
    paidCents: completed.page.reduce((sum, checkout) => sum + keptCents(checkout), 0),
    capped: !completed.isDone,
  };
}

/**
 * Returns the sum of `keptCents` over an Event's completed Checkouts from its `eventRevenue` row.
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

async function addToRevenueRow(ctx: MutationCtx, row: Doc<"eventRevenue">, cents: number) {
  if (row.paidCents === null || cents === 0) return;

  await ctx.db.patch("eventRevenue", row._id, { paidCents: row.paidCents + cents });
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
  checkout: Parameters<typeof keptCents>[0] & Pick<Doc<"checkoutSessions">, "eventId">,
): Promise<void> {
  const { eventId } = checkout;
  const row = await eventRevenueRow(ctx, eventId);

  if (row) {
    await addToRevenueRow(ctx, row, keptCents(checkout));

    return;
  }

  const { bytesRead } = await ctx.meta.getTransactionMetrics();

  if (bytesRead.remaining < REVENUE_READ_BYTES + REVENUE_READ_RESERVE_BYTES) return;

  const { paidCents, capped } = await sumCompletedCheckouts(ctx, eventId, REVENUE_START_READ_LIMIT);

  await ctx.db.insert("eventRevenue", { eventId, paidCents: capped ? null : paidCents });
}

/** Stores what came off a Checkout's payment, and moves its Event's `eventRevenue` total by the change in what the Checkout kept. */
export async function applyDeductions(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  deductions: Partial<
    Pick<Doc<"checkoutSessions">, "lostDisputeCents" | "refundedCents" | "refundRevision">
  >,
): Promise<void> {
  await ctx.db.patch("checkoutSessions", checkout._id, deductions);

  if (checkout.status !== "completed") return;

  const row = await eventRevenueRow(ctx, checkout.eventId);
  const change = keptCents({ ...checkout, ...deductions }) - keptCents(checkout);

  if (row) await addToRevenueRow(ctx, row, change);
}

/**
 * Sets a Checkout's `lostDisputeCents` to the total of its lost Payment disputes. Call it after
 * writing a dispute: it works from every stored dispute, so a repeated or late update changes nothing.
 */
export async function applyLostDisputes(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
): Promise<void> {
  // eslint-disable-next-line @convex-dev/no-collect-in-query -- A payment has a handful of disputes at most, one per challenge its bank opens, and the total needs every lost one.
  const lost = await ctx.db
    .query("paymentDisputes")
    .withIndex("by_checkout_and_status_and_updated_at", (q) =>
      q.eq("checkoutId", checkout._id).eq("status", "lost"),
    )
    .collect();

  const lostDisputeCents = lost.reduce((sum, dispute) => sum + dispute.amountCents, 0);

  if (lostDisputeCents === (checkout.lostDisputeCents ?? 0)) return;

  await applyDeductions(ctx, checkout, { lostDisputeCents });
}

/** Deletes an Event's `eventRevenue` row, if it has one, as part of deleting the Event. */
export async function deleteEventRevenue(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  const row = await eventRevenueRow(ctx, eventId);

  if (row) await ctx.db.delete("eventRevenue", row._id);
}
