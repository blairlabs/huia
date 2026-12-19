"use node";

import { v, ConvexError, type ObjectType } from "convex/values";
import { Result } from "effect";
import { api, internal } from "@/convex/_generated/api";
import { Stripe } from "stripe";
import { completePaidSession, isPaidSession } from "@/convex/checkouts/stripeCompletion";
import { internalAction, env } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import type { Id } from "@/convex/_generated/dataModel";
import { getAppUrl } from "@/convex/lib/appUrl";
import { publicAction, verifiedSubmissionAction } from "@/convex/lib/functions";
import { getStripe, stripeObjectId } from "@/convex/checkouts/stripe";
import { participantAnswers } from "@/convex/tables/events";
import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { runWithAllowlist } from "@/convex/lib/allowlist";
import type { AllowlistRefusal } from "@/shared/allowlist";

import { REFUND_POLICY_CUSTOM_TEXT_PREFIX } from "@/shared/limits";

/**
 * Builds Stripe Checkout `custom_text` showing the Organisation's refund policy link on submit.
 *
 * @param refundPolicyUrl - Normalised refund policy URL, or `null` to omit the message.
 * @returns Stripe `custom_text` configuration, or `undefined` when no URL is set.
 */
export function checkoutCustomText(
  refundPolicyUrl: string | null,
): Stripe.Checkout.SessionCreateParams.CustomText | undefined {
  return refundPolicyUrl
    ? {
        submit: {
          message: `${REFUND_POLICY_CUSTOM_TEXT_PREFIX}${refundPolicyUrl}`,
        },
      }
    : undefined;
}

/**
 * Builds Stripe `payment_intent_data` with the Ticket description, Participant receipt email,
 * and Checkout, Event, Participant, and deployment metadata.
 */
export function checkoutPaymentIntentData(
  checkout: {
    checkoutId: string;
    eventId: string;
    eventName: string;
    attendeeName: string;
    attendeeEmail: string;
  },
  huiaDeployment: string,
): Stripe.Checkout.SessionCreateParams.PaymentIntentData {
  return {
    description: `${checkout.eventName} ticket for ${checkout.attendeeName}`,
    receipt_email: checkout.attendeeEmail,
    metadata: {
      checkoutId: checkout.checkoutId,
      eventId: checkout.eventId,
      attendeeName: checkout.attendeeName,
      attendeeEmail: checkout.attendeeEmail,
      huiaDeployment,
    },
  };
}

type CreateCheckoutResult =
  | { kind: "registered"; accessToken: string }
  | { kind: "redirect"; url: string }
  | VerificationCodeRejected
  | { kind: "discount-code-rejected"; message: string }
  | AllowlistRefusal
  | { kind: "already-registered" }
  | { kind: "full" };

/**
 * Prepares a Checkout after checking the Verification code and Allowlist, returning a Ticket
 * access token immediately for free Registrations, a Stripe Checkout URL for paid ones, or a
 * rejection result.
 */
export const createCheckout = verifiedSubmissionAction({
  args: {
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: participantAnswers,
    discountCode: v.optional(v.string()),
    submissionKey: v.string(),
    verificationCode: v.string(),
    verificationRequest: v.string(),
  },
  emailArg: "attendeeEmail",
  handler: async (ctx, args): Promise<CreateCheckoutResult> => {
    const prep = await runWithAllowlist(
      ctx,
      async (allowlistRevision) =>
        await ctx.runMutation(internal.checkouts.lifecycle.prepare, { ...args, allowlistRevision }),
    );

    if (prep.kind !== "paid") return prep;

    const stripe = getStripe();
    const appUrl = getAppUrl();

    if (Result.isFailure(appUrl)) throw new ConvexError("APP_URL is not configured");

    const eventUrl = `${appUrl.success}/events/${prep.eventSlug}`;

    if (prep.stripeSessionId) {
      const existing = await stripe.checkout.sessions.retrieve(prep.stripeSessionId);

      if (existing.status === "open" && existing.url)
        return { kind: "redirect", url: existing.url };

      if (existing.status === "complete") {
        const completed = await completePaidSession(ctx, existing);

        if (completed && "refunded" in completed) {
          return { kind: "redirect", url: `${eventUrl}/success?cs=${existing.id}` };
        }

        if (completed?.accessToken) {
          return { kind: "registered", accessToken: completed.accessToken };
        }

        return { kind: "redirect", url: `${eventUrl}/success?cs=${existing.id}` };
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
        metadata: { checkoutId: prep.checkoutId, huiaDeployment: env.CONVEX_CLOUD_URL },
        payment_intent_data: checkoutPaymentIntentData(prep, env.CONVEX_CLOUD_URL),
        custom_text: checkoutCustomText(prep.refundPolicyUrl),
        expires_at: prep.stripeExpiresAt,
        success_url: `${eventUrl}/success?cs={CHECKOUT_SESSION_ID}`,
        cancel_url: `${eventUrl}/register`,
      },
      { idempotencyKey: prep.checkoutId },
    );

    if (!session.url) throw new ConvexError("Could not create checkout session");

    const attached = await ctx.runMutation(internal.checkouts.lifecycle.attachSession, {
      checkoutId: prep.checkoutId,
      stripeSessionId: session.id,
    });

    if (attached.superseded) {
      throw new ConvexError("This checkout is no longer available. Reload the page to try again.");
    }

    return { kind: "redirect", url: session.url };
  },
});

const EXPIRE_RETRY_DELAYS_MS = [30_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];

function isPermanentStripeError(err: unknown): err is Stripe.errors.StripeInvalidRequestError {
  return err instanceof Stripe.errors.StripeInvalidRequestError;
}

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
    console.warn("Could not expire superseded Stripe session", stripeSessionId, err);

    return await stripe.checkout.sessions.retrieve(stripeSessionId);
  }
}

/**
 * Expires a superseded open Stripe Checkout session with backoff retries, completing the Checkout
 * if payment already succeeded before expiry.
 */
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

    await ctx.scheduler.runAfter(delayMs, internal.checkouts.actions.expireSupersededSession, {
      ...args,
      attempt: attempt + 1,
    });
  },
});

const REFUND_RETRY_DELAYS_MS = [30_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];

const HOUR_MS = 60 * 60 * 1000;

const REFUND_STATUS_CHECK_DELAYS_MS = [
  HOUR_MS,
  6 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
  24 * HOUR_MS,
];

function isPaymentIntentId(value: string | Stripe.PaymentIntent | null): value is string {
  return typeof value === "string";
}

type RefundOutcome = { id: string; status: string | null };

/**
 * Minimal Stripe client interface for retrieving a Checkout session's PaymentIntent, creating an
 * idempotent refund, and polling refund status.
 */
export type RefundStripe = {
  retrievePaymentIntent(stripeSessionId: string): Promise<string | null>;
  createRefund(paymentIntent: string, idempotencyKey: string): Promise<RefundOutcome>;
  retrieveRefund(refundId: string): Promise<RefundOutcome>;
};

function stripeRefundClient(): RefundStripe {
  return {
    retrievePaymentIntent: async (stripeSessionId) => {
      const session = await getStripe().checkout.sessions.retrieve(stripeSessionId);

      return isPaymentIntentId(session.payment_intent) ? session.payment_intent : null;
    },
    createRefund: async (paymentIntent, idempotencyKey) =>
      await getStripe().refunds.create({ payment_intent: paymentIntent }, { idempotencyKey }),
    retrieveRefund: async (refundId) => await getStripe().refunds.retrieve(refundId),
  };
}

const overflowRefundArgs = {
  checkoutId: v.id("checkoutSessions"),
  stripeSessionId: v.string(),
  attempt: v.optional(v.number()),
};

/** Arguments for initiating or retrying an overflow refund on an unfulfillable paid Checkout. */
export type OverflowRefundArgs = ObjectType<typeof overflowRefundArgs>;

const refundStatusArgs = {
  checkoutId: v.id("checkoutSessions"),
  refundId: v.string(),
  attempt: v.number(),
};

/** Arguments for polling the settlement status of a pending Stripe overflow refund. */
export type RefundStatusArgs = ObjectType<typeof refundStatusArgs>;

async function scheduleRefundCheck(
  ctx: ActionCtx,
  checkoutId: Id<"checkoutSessions">,
  refundId: string,
  attempt: number,
): Promise<void> {
  const delayMs = REFUND_STATUS_CHECK_DELAYS_MS[attempt];

  if (delayMs === undefined) {
    console.error("Gave up waiting for an overflow refund to settle", checkoutId, refundId);

    await ctx.runMutation(internal.checkouts.lifecycle.markRefundFailed, { checkoutId });

    return;
  }

  await ctx.scheduler.runAfter(delayMs, internal.checkouts.actions.checkRefundStatus, {
    checkoutId,
    refundId,
    attempt: attempt + 1,
  });
}

async function recordRefundStatus(
  ctx: ActionCtx,
  checkoutId: Id<"checkoutSessions">,
  refund: RefundOutcome,
  attempt: number,
): Promise<void> {
  if (refund.status === "succeeded") {
    await ctx.runMutation(internal.checkouts.lifecycle.markRefunded, { checkoutId });

    return;
  }

  if (refund.status === "failed" || refund.status === "canceled") {
    console.error("Stripe could not refund an overflow payment", checkoutId, {
      refundId: refund.id,
      status: refund.status,
    });

    await ctx.runMutation(internal.checkouts.lifecycle.markRefundFailed, { checkoutId });

    return;
  }

  await scheduleRefundCheck(ctx, checkoutId, refund.id, attempt);
}

/**
 * Issues an idempotent Stripe refund for an unfulfillable paid Checkout, retrying transient
 * failures with backoff and updating the Checkout to refunded or refund-failed.
 */
export async function runOverflowRefund(
  ctx: ActionCtx,
  stripe: RefundStripe,
  args: OverflowRefundArgs,
): Promise<void> {
  const attempt = args.attempt ?? 0;
  let failure: string | Error = "refund still pending";

  try {
    const paymentIntent = await stripe.retrievePaymentIntent(args.stripeSessionId);

    if (!paymentIntent) {
      console.error(
        "Cannot refund an overflow payment without a PaymentIntent",
        args.stripeSessionId,
        args.checkoutId,
      );

      await ctx.runMutation(internal.checkouts.lifecycle.markRefundFailed, {
        checkoutId: args.checkoutId,
      });

      return;
    }

    const refund = await stripe.createRefund(paymentIntent, `overflow-refund-${args.checkoutId}`);

    await recordRefundStatus(ctx, args.checkoutId, refund, 0);

    return;
  } catch (err) {
    if (isAlreadyRefundedError(err)) {
      await ctx.runMutation(internal.checkouts.lifecycle.markRefunded, {
        checkoutId: args.checkoutId,
      });

      return;
    }

    if (isPermanentStripeError(err)) {
      console.error("Giving up refunding an overflow payment", args.checkoutId, err);

      await ctx.runMutation(internal.checkouts.lifecycle.markRefundFailed, {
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

    await ctx.runMutation(internal.checkouts.lifecycle.markRefundFailed, {
      checkoutId: args.checkoutId,
    });

    return;
  }

  await ctx.scheduler.runAfter(delayMs, internal.checkouts.actions.refundOverflowPayment, {
    ...args,
    attempt: attempt + 1,
  });
}

/** Internal action that runs `runOverflowRefund` against the configured Stripe client. */
export const refundOverflowPayment = internalAction({
  args: overflowRefundArgs,
  handler: async (ctx, args) => await runOverflowRefund(ctx, stripeRefundClient(), args),
});

/**
 * Polls Stripe for a pending overflow refund's status, recording settlement or failure on the
 * Checkout and rescheduling checks while still pending.
 */
export async function runRefundStatusCheck(
  ctx: ActionCtx,
  stripe: RefundStripe,
  args: RefundStatusArgs,
): Promise<void> {
  let refund: RefundOutcome;

  try {
    refund = await stripe.retrieveRefund(args.refundId);
  } catch (err) {
    if (isPermanentStripeError(err)) {
      console.error("Cannot check an overflow refund", args.refundId, err);

      await ctx.runMutation(internal.checkouts.lifecycle.markRefundFailed, {
        checkoutId: args.checkoutId,
      });

      return;
    }

    console.error("Could not check an overflow refund status", args.refundId, err);
    await scheduleRefundCheck(ctx, args.checkoutId, args.refundId, args.attempt);

    return;
  }

  await recordRefundStatus(ctx, args.checkoutId, refund, args.attempt);
}

/** Internal action that runs `runRefundStatusCheck` against the configured Stripe client. */
export const checkRefundStatus = internalAction({
  args: refundStatusArgs,
  handler: async (ctx, args) => await runRefundStatusCheck(ctx, stripeRefundClient(), args),
});

/**
 * Rate-limited public action that retrieves a Stripe Checkout session, applies a paid Checkout if
 * not yet completed, and returns `"pending"`, `"completed"`, `"refunded"`, `"refund-failed"`,
 * `"failed"`, or `"unavailable"`.
 */
export const reconcilePayment = publicAction({
  args: { stripeSessionId: v.string() },
  returns: v.union(
    v.literal("pending"),
    v.literal("completed"),
    v.literal("refunded"),
    v.literal("failed"),
    v.literal("unavailable"),
    v.literal("refund-failed"),
  ),
  handler: async (
    ctx,
    { stripeSessionId },
  ): Promise<"pending" | "completed" | "refunded" | "failed" | "unavailable" | "refund-failed"> => {
    if (!stripeSessionId.startsWith("cs_") || stripeSessionId.length > 256) return "unavailable";

    const allowed = await ctx.runMutation(internal.checkouts.reconciliation.reserveReconciliation, {
      stripeSessionId,
    });

    if (!allowed) return "pending";

    const session = await getStripe().checkout.sessions.retrieve(stripeSessionId);

    if (isPaidSession(session)) {
      const completed = await completePaidSession(ctx, session);

      if (!completed || completed.alreadyCompleted) return "unavailable";

      if (completed.refunded) {
        const status = await ctx.runQuery(api.checkouts.lifecycle.statusBySession, {
          stripeSessionId,
        });

        return status.status === "refund-failed" ? "refund-failed" : "refunded";
      }

      return "completed";
    }

    if (session.status === "expired") return "failed";

    if (session.status === "complete") {
      const paymentIntentId = stripeObjectId(session.payment_intent);

      if (paymentIntentId) {
        const intent = await getStripe().paymentIntents.retrieve(paymentIntentId);

        if (intent.status === "canceled" || intent.status === "requires_payment_method")
          return "failed";
      }
    }

    return "pending";
  },
});
