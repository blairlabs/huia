import { v } from "convex/values";
import { internalQuery } from "@/convex/_generated/server";
import { completedCheckoutForRegistration } from "@/convex/lib/receiptLookup";

const receiptFields = {
  amountCents: v.number(),
  stripePaymentIntentId: v.union(v.string(), v.null()),
};

/**
 * Returns the Checkout amount in cents and Stripe PaymentIntent ID for a Registration's completed
 * Checkout, or `null` if none exists.
 */
export const byRegistration = internalQuery({
  args: { registrationId: v.id("registrations") },
  returns: v.union(v.object(receiptFields), v.null()),
  handler: async (ctx, { registrationId }) => {
    const checkout = await completedCheckoutForRegistration(ctx, registrationId);

    if (!checkout) return null;

    return {
      amountCents: checkout.amountCents,
      stripePaymentIntentId: checkout.stripePaymentIntentId ?? null,
    };
  },
});

/**
 * Returns the Checkout amount in cents and Stripe PaymentIntent ID for a Checkout belonging to
 * `orgId`, or `null` if missing or owned by another Organisation.
 */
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
