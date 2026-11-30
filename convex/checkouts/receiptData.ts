import { v } from "convex/values";
import { internalQuery } from "@/convex/_generated/server";

const receiptFields = {
  amountCents: v.number(),
  stripePaymentIntentId: v.union(v.string(), v.null()),
};

export const byRegistration = internalQuery({
  args: { registrationId: v.id("registrations") },
  returns: v.union(v.object(receiptFields), v.null()),
  handler: async (ctx, { registrationId }) => {
    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_completed_registration", (q) => q.eq("detail.registrationId", registrationId))
      .first();

    if (!checkout) return null;

    return {
      amountCents: checkout.amountCents,
      stripePaymentIntentId: checkout.stripePaymentIntentId ?? null,
    };
  },
});

export const forOrgCheckout = internalQuery({
  args: { orgId: v.id("organizations"), checkoutId: v.id("checkoutSessions") },
  returns: v.union(v.object(receiptFields), v.null()),
  handler: async (ctx, { orgId, checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return null;

    const event = await ctx.db.get("events", checkout.eventId);
    const checkoutOrgId = event?.orgId ?? checkout.deletedEvent?.orgId;

    if (checkoutOrgId !== orgId) return null;

    return {
      amountCents: checkout.amountCents,
      stripePaymentIntentId: checkout.stripePaymentIntentId ?? null,
    };
  },
});
