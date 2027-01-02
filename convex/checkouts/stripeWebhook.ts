"use node";

import type Stripe from "stripe";
import * as Effect from "effect/Effect";
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalAction } from "@/convex/_generated/server";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import type { ActionCtx } from "@/convex/_generated/server";
import { casesHandled } from "@/shared/defects";
import type { LogFields } from "@/shared/log-line";
import { disputeStatusSchema } from "@/shared/payment-disputes";
import { completeWebhookPayment, isPaidSession } from "@/convex/checkouts/stripeCompletion";
import type { StripePaymentNotAppliedError } from "@/convex/checkouts/stripeCompletion";
import {
  StripeClient,
  stripeClientLayer,
  stripeFailureFields,
  stripeObjectId,
} from "@/convex/checkouts/stripe";
import type {
  StripeConfigError,
  StripeRequestError,
  StripeWebhookVerificationError,
} from "@/convex/checkouts/stripe";

const stripeWebhookOutcome = v.object({
  kind: v.union(
    v.literal("processed"),
    v.literal("invalid-signature"),
    v.literal("invalid-payload"),
    v.literal("not-configured"),
    v.literal("retry-later"),
    v.literal("failed"),
  ),
});

/** Result of handling one Stripe webhook delivery, mapped to an HTTP status by the webhook route. */
export type StripeWebhookOutcome = Infer<typeof stripeWebhookOutcome>;

/** Finds the Checkout a PaymentIntent paid for, first completing it when its own webhook has not arrived yet. */
const findPaidCheckout = Effect.fn("findPaidCheckout")(function* (
  ctx: ActionCtx,
  paymentIntentId: string,
) {
  const stripe = yield* StripeClient;

  const findCheckout = (args: { stripePaymentIntentId?: string; stripeSessionId?: string }) =>
    Effect.promise(() => ctx.runQuery(internal.checkouts.disputes.findPaymentCheckout, args));

  const direct = yield* findCheckout({ stripePaymentIntentId: paymentIntentId });

  if (direct?.settled) return direct;

  const session = yield* stripe.findCheckoutSession(paymentIntentId);
  const match = direct ?? (session ? yield* findCheckout({ stripeSessionId: session.id }) : null);

  if (match && !match.settled && session && isPaidSession(session))
    yield* applyWebhookPayment(ctx, session);

  return match;
});

/** Reads what Stripe has refunded of a payment and records it. Returns `stale` when an overlapping delivery recorded it in between. */
const recordStripeRefunds = Effect.fn("recordStripeRefunds")(function* (
  ctx: ActionCtx,
  paymentIntentId: string,
) {
  const stripe = yield* StripeClient;
  const match = yield* findPaidCheckout(ctx, paymentIntentId);

  if (!match) return null;

  const refundedCents = yield* stripe.refundedCents(paymentIntentId);

  return yield* Effect.promise(() =>
    ctx.runMutation(internal.checkouts.stripeRefunds.recordRefundedTotal, {
      checkoutId: match.checkoutId,
      refundedCents,
      expectedRevision: match.refundRevision,
    }),
  );
});

/** Reads a dispute from Stripe and records it. Returns `stale` when an overlapping delivery recorded it in between. */
const recordStripeDispute = Effect.fn("recordStripeDispute")(function* (
  ctx: ActionCtx,
  disputeId: string,
) {
  const stripe = yield* StripeClient;

  const expectedRevision = yield* Effect.promise(() =>
    ctx.runQuery(internal.checkouts.disputes.disputeRevision, { stripeDisputeId: disputeId }),
  );

  const dispute = yield* stripe.retrieveDispute(disputeId);
  const parsedStatus = disputeStatusSchema.safeParse(dispute.status);

  if (!parsedStatus.success) return null;
  const { paymentIntentId } = dispute;
  const match = paymentIntentId ? yield* findPaidCheckout(ctx, paymentIntentId) : null;

  return yield* Effect.promise(() =>
    ctx.runMutation(internal.checkouts.disputes.recordDispute, {
      stripeDisputeId: disputeId,
      stripePaymentIntentId: paymentIntentId,
      checkoutId: match?.checkoutId ?? null,
      status: parsedStatus.data,
      amountCents: dispute.amountCents,
      expectedRevision,
    }),
  );
});

function applyWebhookPayment(ctx: ActionCtx, session: Stripe.Checkout.Session) {
  return Effect.promise(() => completeWebhookPayment(ctx, session)).pipe(
    Effect.flatMap(Effect.fromResult),
  );
}

function releaseCheckout(
  ctx: ActionCtx,
  stripeSessionId: string,
  reason: "expired" | "async_payment_failed",
) {
  return Effect.promise(() =>
    ctx.runMutation(internal.checkouts.lifecycle.release, { stripeSessionId, reason }),
  );
}

/**
 * Verifies a Stripe webhook delivery and applies `charge.dispute.*`, `refund.*` and
 * `checkout.session.*` events: records Payment disputes and refunds, completes paid Checkouts,
 * extends async-payment holds, and releases expired and failed Checkouts.
 *
 * @returns `StripeConfigError` when the webhook secret is missing, `StripeWebhookVerificationError` for a bad signature, `StripeRequestError` when a Stripe lookup fails, or `StripePaymentNotAppliedError` when a payment for this deployment cannot be applied yet.
 */
export const processStripeWebhook: (
  ctx: ActionCtx,
  payload: string,
  signature: string,
) => Effect.Effect<
  void,
  | StripeConfigError
  | StripeWebhookVerificationError
  | StripeRequestError
  | StripePaymentNotAppliedError,
  StripeClient
> = Effect.fn("processStripeWebhook")(function* (ctx, payload, signature) {
  const stripe = yield* StripeClient;
  const event = yield* stripe.verifyWebhookEvent(payload, signature);

  // oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Stripe.Event.Type is an open vendor union; unhandled events are acknowledged
  switch (event.type) {
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed":
      return yield* recordStripeDispute(ctx, event.data.object.id).pipe(
        Effect.repeat({ while: (recorded) => recorded === "stale" }),
        Effect.asVoid,
      );
    case "refund.created":
    case "refund.updated":
    case "refund.failed": {
      const paymentIntentId = stripeObjectId(event.data.object.payment_intent);

      if (!paymentIntentId) return;

      return yield* recordStripeRefunds(ctx, paymentIntentId).pipe(
        Effect.repeat({ while: (recorded) => recorded === "stale" }),
        Effect.asVoid,
      );
    }

    case "checkout.session.completed":
      if (
        event.data.object.payment_status === "paid" ||
        event.data.object.payment_status === "no_payment_required"
      ) {
        return yield* applyWebhookPayment(ctx, event.data.object);
      }

      return yield* Effect.promise(() =>
        ctx.runMutation(internal.checkouts.lifecycle.markProcessing, {
          stripeSessionId: event.data.object.id,
        }),
      );
    case "checkout.session.async_payment_succeeded":
      return yield* applyWebhookPayment(ctx, event.data.object);
    case "checkout.session.expired":
      return yield* releaseCheckout(ctx, event.data.object.id, "expired");
    case "checkout.session.async_payment_failed":
      return yield* releaseCheckout(ctx, event.data.object.id, "async_payment_failed");
    default:
      break;
  }
});

/**
 * Internal action that runs `processStripeWebhook` against the configured Stripe client.
 *
 * @returns `processed`, `invalid-signature` for a bad signature, `invalid-payload` for a verified body that is not JSON, `not-configured` when a Stripe secret is missing, `retry-later` when Stripe is unavailable or the payment cannot be applied yet, or `failed` when Stripe rejects a lookup.
 */
export const handleWebhook = internalAction({
  args: { payload: v.string(), signature: v.string() },
  returns: stripeWebhookOutcome,
  handler: async (ctx, { payload, signature }): Promise<StripeWebhookOutcome> =>
    await runConvexAction(
      processStripeWebhook(ctx, payload, signature).pipe(
        Effect.provide(stripeClientLayer),
        Effect.as({ kind: "processed" as const }),
        Effect.catchTags({
          StripeWebhookVerificationError: ({ reason }) =>
            Effect.logWarning(
              "Rejected a Stripe webhook delivery. If Stripe's own deliveries are rejected, inspect them in the Stripe dashboard and check STRIPE_WEBHOOK_SECRET against the endpoint's signing secret.",
              { reason } satisfies LogFields,
            ).pipe(
              Effect.as({
                kind:
                  reason === "InvalidPayload"
                    ? ("invalid-payload" as const)
                    : ("invalid-signature" as const),
              }),
            ),
          StripeConfigError: ({ operation, reason }) =>
            Effect.logError(
              "Stripe webhook is not configured. Restore the missing Stripe secret for the existing webhook endpoint, then check the failed delivery in the Stripe dashboard and resend it if it has not since succeeded.",
              { operation, reason } satisfies LogFields,
            ).pipe(Effect.as({ kind: "not-configured" as const })),
          /** `lifecycle.complete` has already logged a missing Event, with its Checkout. */
          StripePaymentNotAppliedError: ({ message, reason, stripeSessionId }) =>
            (reason === "EventMissing"
              ? Effect.void
              : Effect.logError(message, { stripeSessionId } satisfies LogFields)
            ).pipe(Effect.as({ kind: "retry-later" as const })),
          StripeRequestError: (error) =>
            Effect.logError(
              "Stripe webhook could not read from Stripe. If a Stripe request ID was logged, look it up in the Stripe dashboard; otherwise check Stripe's status and this deployment's connection to Stripe.",
              stripeFailureFields(error),
            ).pipe(
              Effect.as({
                kind:
                  error.reason === "Unavailable" ? ("retry-later" as const) : ("failed" as const),
              }),
            ),
        }),
      ),
      casesHandled,
    ),
});
