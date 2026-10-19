"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import Stripe from "stripe";
import { action, internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { CHECKOUT_ATTEMPT_SEARCH_PARAM } from "./lib/checkoutAttempt";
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
        // Carry the attempt back so cancelling resumes this checkout (same
        // details reuse it; edited details supersede it) instead of starting
        // a new attempt that leaves this session and its discount hold behind.
        cancel_url: `${eventUrl}/register?${CHECKOUT_ATTEMPT_SEARCH_PARAM}=${prep.submissionKey}`,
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

// Delays before each retry of a failed expiry; five attempts in total.
const EXPIRE_RETRY_DELAYS_MS = [30_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];

// A rejected request (e.g. resource_missing, or a session that can no longer
// be expired) won't succeed on retry. Network, rate-limit, API and auth errors
// might, so those are retried.
function isPermanentStripeError(err: unknown): boolean {
  return err instanceof Stripe.errors.StripeInvalidRequestError;
}

async function expireOpenSession(
  stripe: Stripe,
  stripeSessionId: string,
  options: Stripe.RequestOptions,
): Promise<Stripe.Checkout.Session> {
  const session = await stripe.checkout.sessions.retrieve(stripeSessionId, undefined, options);
  if (session.status !== "open") return session;
  try {
    return await stripe.checkout.sessions.expire(stripeSessionId, undefined, options);
  } catch (err) {
    // It may have completed or expired in the meantime; re-read to decide.
    console.warn("Could not expire superseded Stripe session", stripeSessionId, err);
    return await stripe.checkout.sessions.retrieve(stripeSessionId, undefined, options);
  }
}

// Closes the Stripe session of a checkout that a resubmission superseded. If
// the customer paid it first, register them anyway: a successful payment must
// never be dropped. `checkouts.complete` honours a locally expired checkout.
// A session left open by a transient failure is retried with backoff until
// Stripe would expire it anyway.
export const expireSupersededSession = internalAction({
  args: {
    stripeSessionId: v.string(),
    stripeAccountId: v.string(),
    stripeExpiresAt: v.number(),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const attempt = args.attempt ?? 0;
    let failure: unknown = "session still open";
    try {
      const session = await expireOpenSession(getStripe(), args.stripeSessionId, {
        stripeAccount: args.stripeAccountId,
      });
      // Already expired: nothing to do. Async payments still processing are
      // finalised by the async_payment_succeeded webhook.
      await completePaidSession(ctx, session);
      if (session.status !== "open") return;
    } catch (err) {
      if (isPermanentStripeError(err)) {
        console.warn("Not retrying superseded Stripe session expiry", args.stripeSessionId, err);
        return;
      }
      failure = err;
    }

    const delayMs = EXPIRE_RETRY_DELAYS_MS[attempt];
    if (delayMs === undefined || Date.now() + delayMs >= args.stripeExpiresAt * 1000) {
      console.error(
        "Gave up expiring superseded Stripe session; Stripe will expire it",
        args.stripeSessionId,
        { attempts: attempt + 1, stripeExpiresAt: args.stripeExpiresAt },
        failure,
      );
      return;
    }
    await ctx.scheduler.runAfter(delayMs, internal.checkoutsActions.expireSupersededSession, {
      ...args,
      attempt: attempt + 1,
    });
  },
});
