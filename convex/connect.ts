import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireMembership } from "./lib/auth";

export const status = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireMembership(ctx, orgId);
    const org = await ctx.db.get(orgId);
    if (!org) return null;
    return {
      connected: Boolean(org.stripeAccountId),
      paymentsEnabled: org.stripePaymentsEnabled === true,
    };
  },
});
