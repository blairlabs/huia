"use node";

import { ConvexError, v } from "convex/values";
import { Effect, Match } from "effect";
import { internal } from "@/convex/_generated/api";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { memberAction, ticketAction } from "@/convex/lib/functions";
import { StripeClient, stripeClientLayer } from "@/convex/checkouts/stripe";
import type { StripeRequestError, StripeResponseError } from "@/convex/checkouts/stripe";

/** Checkout amount in cents and optional PaymentIntent ID needed to fetch a Stripe receipt URL. */
type CheckoutReceiptFacts = {
  amountCents: number;
  stripePaymentIntentId: string | null;
};

function receiptPaymentIntentId(checkout: CheckoutReceiptFacts): string | null {
  return checkout.amountCents > 0 ? checkout.stripePaymentIntentId : null;
}

/** Rejection copy for one reader of a receipt lookup. */
type ReceiptMessages = {
  stripeNotConfigured: string;
  receiptUnavailable: string;
};

const TICKET_RECEIPT_MESSAGES: ReceiptMessages = {
  stripeNotConfigured: "Stripe is not configured. Contact the organisation.",
  receiptUnavailable:
    "Stripe could not provide this payment's receipt. Check your email for a Stripe receipt if you received one, or contact the organisation.",
};

const PAYMENT_RECEIPT_MESSAGES: ReceiptMessages = {
  stripeNotConfigured: "Stripe is not configured. Ask the person who runs Huia to set it up.",
  receiptUnavailable:
    "Stripe could not provide this payment's receipt. Use Open in Stripe to view the payment in Stripe.",
};

function receiptRejection(
  reason: StripeRequestError["reason"] | StripeResponseError["reason"],
  messages: ReceiptMessages,
): ConvexError<string> {
  return new ConvexError(
    Match.value(reason).pipe(
      Match.when("Unavailable", () => "Stripe is unavailable right now. Try again shortly."),
      Match.orElse(() => messages.receiptUnavailable),
    ),
  );
}

/** Stripe IDs that let an operator find a failed receipt lookup in the Stripe dashboard. */
function stripeReceiptFailureFields(error: StripeRequestError | StripeResponseError) {
  return Match.valueTags(error, {
    StripeRequestError: ({ resourceId, code, requestId }) => ({ resourceId, code, requestId }),
    StripeResponseError: ({ resourceId }) => ({ resourceId }),
  });
}

async function publicReceiptUrl(
  checkout: CheckoutReceiptFacts,
  messages: ReceiptMessages,
): Promise<string | null> {
  const paymentIntentId = receiptPaymentIntentId(checkout);

  if (!paymentIntentId) return null;

  return await runConvexAction(
    StripeClient.pipe(
      Effect.flatMap((stripe) => stripe.receiptUrl(paymentIntentId)),
      Effect.provide(stripeClientLayer),
      Effect.tapErrorTag(["StripeRequestError", "StripeResponseError"], (error) =>
        Effect.logError("Could not load a Stripe receipt", stripeReceiptFailureFields(error)),
      ),
    ),
    Match.valueTags({
      StripeConfigError: () => new ConvexError(messages.stripeNotConfigured),
      StripeRequestError: (error) => receiptRejection(error.reason, messages),
      StripeResponseError: (error) => receiptRejection(error.reason, messages),
    }),
  );
}

/**
 * Ticket-authenticated action returning the Stripe receipt URL for the Ticket's completed
 * Checkout, or `null` if the Checkout was free or has no receipt.
 *
 * @throws {ConvexError} When Stripe is not configured, unavailable, or cannot provide the receipt.
 */
export const receiptUrlForTicket = ticketAction({
  args: {},
  handler: async (ctx): Promise<string | null> => {
    const checkout: CheckoutReceiptFacts | null = await ctx.runQuery(
      internal.checkouts.receiptData.byRegistration,
      { registrationId: ctx.registration._id },
    );

    if (!checkout) return null;

    return await publicReceiptUrl(checkout, TICKET_RECEIPT_MESSAGES);
  },
});

/**
 * Organisation-scoped action (requiring `payments:read`) returning the Stripe receipt URL for a
 * Checkout, or `null` when the Checkout was free or has no receipt.
 *
 * @throws {ConvexError} When the Payment is not found, or Stripe is not configured, unavailable, or cannot provide the receipt.
 */
export const receiptUrlForPayment = memberAction({
  permission: "payments:read",
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }): Promise<string | null> => {
    const checkout: CheckoutReceiptFacts | null = await ctx.runQuery(
      internal.checkouts.receiptData.forOrgCheckout,
      { orgId: ctx.org._id, checkoutId },
    );

    if (!checkout)
      throw new ConvexError("Payment not found. Reload the page and check it still exists.");

    return await publicReceiptUrl(checkout, PAYMENT_RECEIPT_MESSAGES);
  },
});
