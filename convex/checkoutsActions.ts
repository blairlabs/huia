"use node";

import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { Stripe } from "stripe";
import { action, internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { getAppUrl } from "./lib/appUrl";
import { getStripe } from "./lib/stripe";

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
): Promise<{ accessToken: string } | { refunded: true } | null> {
  if (!isPaidSession(session)) return null;

  return await ctx.runMutation(internal.checkouts.complete, { stripeSessionId: session.id });
}

// Public registration flow: event validation happens in internal.checkouts.prepare.
// eslint-disable-next-line @convex-dev/require-access-control
export const createCheckout = action({
  args: {
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
    discountCode: v.optional(v.string()),
    submissionKey: v.string(),
  },
  handler: async (ctx, args): Promise<{ accessToken: string } | { url: string }> => {
    const prep = await ctx.runMutation(internal.checkouts.prepare, args);

    if (prep.kind === "registered") return { accessToken: prep.accessToken };

    const stripe = getStripe();
    const appUrl = getAppUrl();
    const eventUrl = `${appUrl}/events/${prep.eventSlug}`;

    // A retried submission whose Stripe session already exists resumes it.
    if (prep.stripeSessionId) {
      const existing = await stripe.checkout.sessions.retrieve(prep.stripeSessionId);

      if (existing.status === "open" && existing.url) return { url: existing.url };

      if (existing.status === "complete") {
        // Paid, but the webhook hasn't confirmed it yet: finalise now so a
        // retry never starts a second payment for the same submission.
        const completed = await completePaidSession(ctx, existing);

        // The Event filled before this payment landed; the success page shows
        // the refund instead of a ticket.
        if (completed && "refunded" in completed) {
          return { url: `${eventUrl}/success?cs=${existing.id}` };
        }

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
      { idempotencyKey: prep.checkoutId },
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
function isPermanentStripeError(err: unknown): err is Stripe.errors.StripeInvalidRequestError {
  return err instanceof Stripe.errors.StripeInvalidRequestError;
}

// Stripe reports this when the PaymentIntent is already fully refunded (for
// example a refund that landed but whose response was lost). That is success.
function isAlreadyRefundedError(err: unknown): err is Stripe.errors.StripeInvalidRequestError {
  return (
    err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "charge_already_refunded"
  );
}

async function expireOpenSession(
  stripe: Stripe,
  stripeSessionId: string,
): Promise<Stripe.Checkout.Session> {
  const session = await stripe.checkout.sessions.retrieve(stripeSessionId);

  if (session.status !== "open") return session;

  try {
    return await stripe.checkout.sessions.expire(stripeSessionId);
  } catch (err) {
    // It may have completed or expired in the meantime; re-read to decide.
    console.warn("Could not expire superseded Stripe session", stripeSessionId, err);

    return await stripe.checkout.sessions.retrieve(stripeSessionId);
  }
}

// Closes the Stripe session of a checkout that a resubmission superseded. If the
// customer paid it first, register them anyway: a successful payment must never be
// dropped. `checkouts.complete` honours a locally expired checkout, and a session
// left open by a transient failure is retried until Stripe would expire it.
export const expireSupersededSession = internalAction({
  args: {
    stripeSessionId: v.string(),
    stripeExpiresAt: v.number(),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const attempt = args.attempt ?? 0;
    let failure: string | Error = "session still open";

    try {
      const session = await expireOpenSession(getStripe(), args.stripeSessionId);
      // Already expired: nothing to do. Async payments still processing are
      // finalised by the async_payment_succeeded webhook.
      await completePaidSession(ctx, session);

      if (session.status !== "open") return;
    } catch (err) {
      if (isPermanentStripeError(err)) {
        console.warn("Not retrying superseded Stripe session expiry", args.stripeSessionId, err);

        return;
      }

      failure = err instanceof Error ? err : String(err);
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

// Delays before each retry of a failed refund; five attempts in total, matching
// the expiry retries. Stripe's idempotency key makes the repeat safe.
const REFUND_RETRY_DELAYS_MS = [30_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];

// A Checkout Session's `payment_intent` is an id, an expanded object, or null.
// Refunds take the id.
function isPaymentIntentId(value: string | Stripe.PaymentIntent | null): value is string {
  return typeof value === "string";
}

// Refunds, in full, a payment that arrived after the Event filled up. The
// checkout is already marked "refunded"; this only moves money and records
// when Stripe confirmed it. A retried webhook cannot double-refund because the
// idempotency key is the checkout.
export const refundOverflowPayment = internalAction({
  args: {
    checkoutId: v.id("checkoutSessions"),
    stripeSessionId: v.string(),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const attempt = args.attempt ?? 0;
    let failure: string | Error = "refund still pending";

    try {
      const stripe = getStripe();
      const session = await stripe.checkout.sessions.retrieve(args.stripeSessionId);
      const paymentIntent = session.payment_intent;

      if (!isPaymentIntentId(paymentIntent)) {
        console.error(
          "Cannot refund an overflow payment without a PaymentIntent",
          args.stripeSessionId,
          args.checkoutId,
        );

        await ctx.runMutation(internal.checkouts.markRefundFailed, {
          checkoutId: args.checkoutId,
        });

        return;
      }

      await stripe.refunds.create(
        { payment_intent: paymentIntent },
        { idempotencyKey: `overflow-refund-${args.checkoutId}` },
      );

      await ctx.runMutation(internal.checkouts.markRefunded, { checkoutId: args.checkoutId });

      return;
    } catch (err) {
      if (isAlreadyRefundedError(err)) {
        await ctx.runMutation(internal.checkouts.markRefunded, { checkoutId: args.checkoutId });

        return;
      }

      if (isPermanentStripeError(err)) {
        console.error("Giving up refunding an overflow payment", args.checkoutId, err);

        await ctx.runMutation(internal.checkouts.markRefundFailed, {
          checkoutId: args.checkoutId,
        });

        return;
      }

      failure = err instanceof Error ? err : String(err);
    }

    const delayMs = REFUND_RETRY_DELAYS_MS[attempt];

    if (delayMs === undefined) {
      console.error("Gave up refunding an overflow payment", args.checkoutId, {
        attempts: attempt + 1,
        failure,
      });

      await ctx.runMutation(internal.checkouts.markRefundFailed, {
        checkoutId: args.checkoutId,
      });

      return;
    }

    await ctx.scheduler.runAfter(delayMs, internal.checkoutsActions.refundOverflowPayment, {
      ...args,
      attempt: attempt + 1,
    });
  },
});
