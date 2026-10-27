"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { getAppUrl } from "./lib/appUrl";
import { getStripe } from "./lib/stripe";

const answerValue = v.union(v.string(), v.boolean(), v.null());

export const createCheckout = action({
  args: {
    orgSlug: v.string(),
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
    discountCode: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ accessToken: string } | { url: string }> => {
    const prep = await ctx.runMutation(internal.checkouts.prepare, args);
    if (prep.kind === "free") return { accessToken: prep.accessToken };

    const stripe = getStripe();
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
        // Stripe requires expires_at to be at least 30 minutes ahead; use a
        // buffer so clock skew / latency can't push the value under the minimum
        // and have Stripe reject the session. The local checkout TTL is longer
        // still, so our expiry sweep never races ahead of Stripe's.
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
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
