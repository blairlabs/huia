import { v } from "convex/values";
import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { components } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";

const reconciliationLimits = new RateLimiter(components.rateLimiter, {
  reconciliationRequests: { kind: "token bucket", rate: 120, period: MINUTE, capacity: 40 },
  checkoutReconciliation: { kind: "token bucket", rate: 4, period: MINUTE, capacity: 1 },
});

/**
 * Verifies that a Checkout exists for `stripeSessionId` and consumes global and per-session rate
 * limit tokens, returning `true` when reconciliation may proceed.
 */
export const reserveReconciliation = internalMutation({
  args: { stripeSessionId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
      .unique();

    if (!checkout) return false;
    const global = await reconciliationLimits.limit(ctx, "reconciliationRequests");

    if (!global.ok) return false;

    const result = await reconciliationLimits.limit(ctx, "checkoutReconciliation", {
      key: stripeSessionId,
    });

    return result.ok;
  },
});
