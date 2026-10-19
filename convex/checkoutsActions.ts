"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type Stripe from "stripe";
import { action, internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { getAppUrl, getStripe } from "./lib/stripe";

const answerValue = v.union(v.string(), v.boolean(), v.null());

function isPaidSession(session: Stripe.Checkout.Session): boolean {
  return (
    session.status === "complete" &&
    (session.payment_status === "paid" || session.payment_status === "no_payment_required")
  );
}

// Registers a paid session through the same idempotent mutation the webhook
// uses, so a payment is never dropped whichever path sees it first.
async function completePaidSession(
  ctx: ActionCtx,
  session: Stripe.Checkout.Session,
): Promise<{ accessToken: string } | null> {
  if (!isPaidSession(session)) return null;
  return await ctx.runMutation(internal.checkouts.complete, { stripeSessionId: session.id });
}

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
    const appUrl = getAppUrl();
    const eventUrl = `${appUrl}/${prep.orgSlug}/${prep.eventSlug}`;

    // A retried submission whose Stripe session already exists resumes it.
    if (prep.stripeSessionId) {
      const existing = await stripe.checkout.sessions.retrieve(prep.stripeSessionId, undefined, {
        stripeAccount: prep.stripeAccountId,
      });
      if (existing.status === "open" && existing.url) return { url: existing.url };
      if (existing.status === "complete") {
        // Paid, but the webhook hasn't confirmed it yet: finalise now so a
        // retry never starts a second payment for the same submission.
        const completed = await completePaidSession(ctx, existing);
        if (completed) return completed;
        // Async payment still processing: the success page waits for it.
        return { url: `${eventUrl}/success?cs=${existing.id}` };
      }
      throw new ConvexError("This checkout is no longer available. Reload the page to try again.");
    }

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
        success_url: `${eventUrl}/success?cs={CHECKOUT_SESSION_ID}`,
        cancel_url: `${eventUrl}/register`,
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

// Closes the Stripe session of a checkout that a resubmission superseded. If
// the customer paid it first, register them anyway: a successful payment must
// never be dropped. `checkouts.complete` honours a locally expired checkout.
export const expireSupersededSession = internalAction({
  args: { stripeSessionId: v.string(), stripeAccountId: v.string() },
  handler: async (ctx, { stripeSessionId, stripeAccountId }) => {
    const stripe = getStripe();
    const options = { stripeAccount: stripeAccountId };
    let session = await stripe.checkout.sessions.retrieve(stripeSessionId, undefined, options);
    if (session.status === "open") {
      try {
        session = await stripe.checkout.sessions.expire(stripeSessionId, undefined, options);
      } catch (err) {
        // Most likely completed or expired in the meantime; re-read to decide.
        console.warn("Could not expire superseded Stripe session", stripeSessionId, err);
        session = await stripe.checkout.sessions.retrieve(stripeSessionId, undefined, options);
      }
    }
    // Already expired: nothing to do. Async payments still processing are
    // finalised by the async_payment_succeeded webhook.
    await completePaidSession(ctx, session);
  },
});
