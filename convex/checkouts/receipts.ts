"use node";

import { ConvexError, v } from "convex/values";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import { memberAction, ticketAction } from "@/convex/lib/functions";
import { getStripe } from "@/convex/checkouts/stripe";

type PaymentIntentReceipt = {
  latest_charge: string | { receipt_url: string | null } | null;
};

/** Minimal Stripe client interface for fetching a PaymentIntent with its latest charge expanded. */
export type ReceiptStripe = {
  retrievePaymentIntent(paymentIntentId: string): Promise<PaymentIntentReceipt>;
};

/** Checkout amount in cents and optional PaymentIntent ID needed to fetch a Stripe receipt URL. */
export type CheckoutReceiptFacts = {
  amountCents: number;
  stripePaymentIntentId: string | null;
};

/** Creates a `ReceiptStripe` client backed by the configured Stripe SDK. */
export function stripeReceiptClient(): ReceiptStripe {
  return {
    retrievePaymentIntent: async (paymentIntentId) =>
      await getStripe().paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] }),
  };
}

const paymentIntentReceiptSchema = z.object({
  latest_charge: z.union([
    z.object({ receipt_url: z.string().nullable() }).transform((charge) => charge.receipt_url),
    z.string().transform(() => null),
    z.null().transform(() => null),
  ]),
});

/**
 * Returns the Stripe receipt URL from the Checkout's latest charge, or `null` when the Checkout
 * was free, has no PaymentIntent ID, or has no receipt URL on its latest charge.
 */
export async function checkoutReceiptUrl(
  stripe: ReceiptStripe,
  checkout: CheckoutReceiptFacts,
): Promise<string | null> {
  if (checkout.amountCents <= 0 || !checkout.stripePaymentIntentId) return null;

  const paymentIntent = await stripe.retrievePaymentIntent(checkout.stripePaymentIntentId);

  return paymentIntentReceiptSchema.parse(paymentIntent).latest_charge;
}

/**
 * Ticket-authenticated action returning the Stripe receipt URL for the Ticket's completed
 * Checkout, or `null` if unavailable.
 */
export const receiptUrlForTicket = ticketAction({
  args: {},
  handler: async (ctx): Promise<string | null> => {
    const checkout: CheckoutReceiptFacts | null = await ctx.runQuery(
      internal.checkouts.receiptData.byRegistration,
      { registrationId: ctx.registration._id },
    );

    if (!checkout) return null;

    return await checkoutReceiptUrl(stripeReceiptClient(), checkout);
  },
});

/**
 * Organisation-scoped action (requiring `payments:read`) returning the Stripe receipt URL for a
 * Checkout, or `null` when the Checkout was free or has no receipt.
 */
export const receiptUrlForPayment = memberAction({
  permission: "payments:read",
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }): Promise<string | null> => {
    const checkout: CheckoutReceiptFacts | null = await ctx.runQuery(
      internal.checkouts.receiptData.forOrgCheckout,
      { orgId: ctx.org._id, checkoutId },
    );

    if (!checkout) throw new ConvexError("Payment not found");

    return await checkoutReceiptUrl(stripeReceiptClient(), checkout);
  },
});
