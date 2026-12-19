"use node";

import { v, ConvexError, type ObjectType } from "convex/values";
import { api, internal } from "@/convex/_generated/api";
import { Stripe } from "stripe";
import { Effect, Result } from "effect";
import { completePaidSession, isPaidSession } from "@/convex/checkouts/stripeCompletion";
import { internalAction, env } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import type { Id } from "@/convex/_generated/dataModel";
import { getAppUrl } from "@/convex/lib/appUrl";
import { publicAction, verifiedSubmissionAction } from "@/convex/lib/functions";
import {
  getStripe,
  StripeClient,
  stripeClientLayer,
  stripeObjectId,
  type StripeRefund,
  type StripeRequestError,
} from "@/convex/checkouts/stripe";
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
  refund: StripeRefund,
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

function markRefundFailed(ctx: ActionCtx, checkoutId: Id<"checkoutSessions">): Effect.Effect<void> {
  return Effect.promise(
    async (): Promise<null> =>
      await ctx.runMutation(internal.checkouts.lifecycle.markRefundFailed, { checkoutId }),
  ).pipe(Effect.asVoid);
}

function stripeFailureFields(error: StripeRequestError) {
  return {
    operation: error.operation,
    reason: error.reason,
    code: error.code,
    requestId: error.requestId,
  };
}

async function retryOverflowRefund(
  ctx: ActionCtx,
  args: OverflowRefundArgs,
  failure: StripeRequestError,
): Promise<void> {
  const attempt = args.attempt ?? 0;
  const delayMs = REFUND_RETRY_DELAYS_MS[attempt];

  if (delayMs === undefined) {
    console.error("Gave up refunding an overflow payment", args.checkoutId, {
      attempts: attempt + 1,
      ...stripeFailureFields(failure),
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

/**
 * Issues an idempotent Stripe refund for an unfulfillable paid Checkout, retrying while Stripe is
 * unavailable and updating the Checkout to refunded or refund-failed.
 */
export const runOverflowRefund: (
  ctx: ActionCtx,
  args: OverflowRefundArgs,
) => Effect.Effect<void, never, StripeClient> = Effect.fn("runOverflowRefund")(function* (
  ctx: ActionCtx,
  args: OverflowRefundArgs,
) {
  const stripe = yield* StripeClient;

  const created = yield* Effect.result(
    Effect.gen(function* () {
      const session = yield* stripe.retrieveCheckoutSession(args.stripeSessionId);
      const paymentIntentId = stripeObjectId(session.payment_intent);

      if (!paymentIntentId) return undefined;

      return yield* stripe.createRefund(paymentIntentId, `overflow-refund-${args.checkoutId}`);
    }),
  );

  if (Result.isSuccess(created)) {
    const refund = created.success;

    if (refund) {
      return yield* Effect.promise(() => recordRefundStatus(ctx, args.checkoutId, refund, 0));
    }

    console.error(
      "Cannot refund an overflow payment without a PaymentIntent",
      args.stripeSessionId,
      args.checkoutId,
    );

    return yield* markRefundFailed(ctx, args.checkoutId);
  }

  const failure = created.failure;

  if (failure.code === "charge_already_refunded") {
    return yield* Effect.promise(
      async (): Promise<null> =>
        await ctx.runMutation(internal.checkouts.lifecycle.markRefunded, {
          checkoutId: args.checkoutId,
        }),
    ).pipe(Effect.asVoid);
  }

  if (failure.reason === "InvalidRequest") {
    console.error(
      "Giving up refunding an overflow payment",
      args.checkoutId,
      stripeFailureFields(failure),
    );

    return yield* markRefundFailed(ctx, args.checkoutId);
  }

  yield* Effect.promise(() => retryOverflowRefund(ctx, args, failure));
});

/**
 * Internal action that runs `runOverflowRefund` against the configured Stripe client, marking the
 * refund failed without retrying when `STRIPE_SECRET_KEY` is missing, because no Stripe call can be
 * made until it is set.
 */
export const refundOverflowPayment = internalAction({
  args: overflowRefundArgs,
  handler: async (ctx, args) =>
    await Effect.runPromise(
      runOverflowRefund(ctx, args).pipe(
        Effect.provide(stripeClientLayer),
        Effect.catchTag("StripeConfigError", (error) => {
          console.error(
            "Cannot refund an overflow payment because STRIPE_SECRET_KEY is not configured. Set it, check the payment's refunds in Stripe, refund it if none exists, then record it with checkouts/lifecycle:markRefunded.",
            {
              checkoutId: args.checkoutId,
              reason: error.reason,
            },
          );

          return markRefundFailed(ctx, args.checkoutId);
        }),
      ),
    ),
});

/**
 * Polls Stripe for a pending overflow refund's status, recording settlement or failure on the
 * Checkout and rescheduling checks while still pending.
 */
export const runRefundStatusCheck: (
  ctx: ActionCtx,
  args: RefundStatusArgs,
) => Effect.Effect<void, never, StripeClient> = Effect.fn("runRefundStatusCheck")(function* (
  ctx: ActionCtx,
  args: RefundStatusArgs,
) {
  const stripe = yield* StripeClient;
  const refund = yield* Effect.result(stripe.retrieveRefund(args.refundId));

  if (Result.isSuccess(refund)) {
    const settled = refund.success;

    return yield* Effect.promise(() =>
      recordRefundStatus(ctx, args.checkoutId, settled, args.attempt),
    );
  }

  if (refund.failure.reason === "InvalidRequest") {
    console.error(
      "Cannot check an overflow refund",
      args.refundId,
      stripeFailureFields(refund.failure),
    );

    return yield* markRefundFailed(ctx, args.checkoutId);
  }

  console.error(
    "Could not check an overflow refund status",
    args.refundId,
    stripeFailureFields(refund.failure),
  );
  yield* Effect.promise(() =>
    scheduleRefundCheck(ctx, args.checkoutId, args.refundId, args.attempt),
  );
});

/**
 * Internal action that runs `runRefundStatusCheck` against the configured Stripe client. A missing
 * `STRIPE_SECRET_KEY` keeps the status check scheduled, because the refund already exists in
 * Stripe and its outcome is unknown.
 */
export const checkRefundStatus = internalAction({
  args: refundStatusArgs,
  handler: async (ctx, args) =>
    await Effect.runPromise(
      runRefundStatusCheck(ctx, args).pipe(
        Effect.provide(stripeClientLayer),
        Effect.catchTag("StripeConfigError", (error) => {
          console.error(
            "Cannot check an overflow refund because STRIPE_SECRET_KEY is not configured. Set it so the next scheduled check can read the refund.",
            {
              refundId: args.refundId,
              reason: error.reason,
            },
          );

          return Effect.promise(() =>
            scheduleRefundCheck(ctx, args.checkoutId, args.refundId, args.attempt),
          );
        }),
      ),
    ),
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
