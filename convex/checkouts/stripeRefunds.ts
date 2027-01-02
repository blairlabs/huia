import { v } from "convex/values";
import { internalMutation } from "@/convex/_generated/server";
import { applyDeductions } from "@/convex/checkouts/revenue";

/**
 * Stores how much of a Checkout's payment Stripe says is refunded, and takes it off the Event's
 * revenue. Huia's own refunds change no revenue, because their Checkouts are never completed.
 *
 * @returns `stale` without writing when another total was stored since `expectedRevision` was read, so the caller must read the refunds from Stripe again.
 */
export const recordRefundedTotal = internalMutation({
  args: {
    checkoutId: v.id("checkoutSessions"),
    refundedCents: v.number(),
    expectedRevision: v.number(),
  },
  returns: v.union(v.null(), v.literal("stale")),
  handler: async (ctx, { checkoutId, refundedCents, expectedRevision }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return null;

    if ((checkout.refundRevision ?? 0) !== expectedRevision) return "stale";

    await applyDeductions(ctx, checkout, { refundedCents, refundRevision: expectedRevision + 1 });

    return null;
  },
});
