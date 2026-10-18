"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { getAppUrl, getStripe } from "./lib/stripe";

const answerValue = v.union(v.string(), v.boolean(), v.null());

export const createCheckout = action({
  args: {
    orgSlug: v.string(),
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
    discountCode: v.optional(v.string()),
    submissionKey: v.string(),
  },
  handler: async (ctx, args): Promise<{ accessToken: string } | { url: string }> => {
    const prep = await ctx.runMutation(internal.checkouts.prepare, args);
    if (prep.kind === "free") return { accessToken: prep.accessToken };

    const stripe = getStripe();
    // A retried submission whose Stripe session already exists resumes it.
    if (prep.stripeSessionId) {
      const existing = await stripe.checkout.sessions.retrieve(prep.stripeSessionId, undefined, {
        stripeAccount: prep.stripeAccountId,
      });
      if (existing.status === "open" && existing.url) return { url: existing.url };
      throw new ConvexError("This checkout is no longer available. Reload the page to try again.");
    }

    const appUrl = getAppUrl();
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "nzd",
              unit_amount: prep.amountCents,
              product_data: { name: `${prep.eventName} ticket` },
            },
          },
        ],
        customer_email: prep.attendeeEmail,
        client_reference_id: prep.checkoutId,
        metadata: { checkoutId: prep.checkoutId },
        // Fixed when the checkout was prepared, so a retry under the same
        // idempotency key sends identical params.
        expires_at: prep.stripeExpiresAt,
        success_url: `${appUrl}/${prep.orgSlug}/${prep.eventSlug}/success?cs={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/${prep.orgSlug}/${prep.eventSlug}/register`,
      },
      {
        stripeAccount: prep.stripeAccountId,
        idempotencyKey: prep.checkoutId,
      },
    );

    if (!session.url) throw new ConvexError("Could not create checkout session");

    await ctx.runMutation(internal.checkouts.attachSession, {
      checkoutId: prep.checkoutId,
      stripeSessionId: session.id,
    });

    return { url: session.url };
  },
});
