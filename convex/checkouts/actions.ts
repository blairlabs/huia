"use node";

import { v, ConvexError } from "convex/values";
import type { Infer, ObjectType } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api, internal } from "@/convex/_generated/api";
import type { Stripe } from "stripe";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { completePaidSession } from "@/convex/checkouts/stripeCompletion";
import { internalAction, env } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import type { Id } from "@/convex/_generated/dataModel";
import { retryWriteConflicts } from "@/convex/lib/writeConflicts";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { writeLog } from "@/convex/lib/log";
import { getAppUrl } from "@/convex/lib/appUrl";
import type { AppUrlConfigError } from "@/convex/lib/appUrl";
import { publicAction, verifiedSubmissionAction } from "@/convex/lib/functions";
import {
  StripeClient,
  stripeClientLayer,
  stripeFailureFields,
  stripeObjectId,
} from "@/convex/checkouts/stripe";
import type {
  IStripeClient,
  StripeConfigError,
  StripeRefund,
  StripeRequestError,
} from "@/convex/checkouts/stripe";
import { participantAnswers } from "@/convex/tables/events";
import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { runWithAllowlist } from "@/convex/lib/allowlist";
import type { AllowlistRefusal } from "@/shared/allowlist";

import { casesHandled } from "@/shared/defects";
import { annotateLogFields } from "@/shared/effect-line-logger";
import type { LogFields } from "@/shared/log-line";
import { REFUND_POLICY_CUSTOM_TEXT_PREFIX } from "@/shared/limits";
import { MAX_PENDING_CHECKOUTS_PER_EMAIL } from "@/convex/lib/capacity";
import { checkoutCancellation } from "@/convex/checkouts/lifecycle";
import type { CheckoutRefusalReason } from "@/convex/checkouts/lifecycle";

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

type PaidCheckout = Extract<
  FunctionReturnType<typeof internal.checkouts.lifecycle.prepare>,
  { kind: "paid" }
>;

/** Failure returned when a paid Checkout's Stripe session can no longer be used. */
class CheckoutSessionUnavailableError extends Data.TaggedError("CheckoutSessionUnavailableError")<{
  readonly operation: "createCheckout";
  readonly reason: "SessionClosed" | "SessionSuperseded" | "SessionUrlMissing";
  readonly checkoutId: Id<"checkoutSessions">;
  readonly message: string;
}> {}

function checkoutUnavailableMessage(reason: CheckoutSessionUnavailableError["reason"]): string {
  switch (reason) {
    case "SessionClosed":
    case "SessionSuperseded":
      return "This checkout is no longer available. Reload the page to try again.";
    case "SessionUrlMissing":
      return "Stripe did not return a checkout link. Contact the organisation for help.";
    default:
      return casesHandled(reason, "Unknown unavailable checkout reason");
  }
}

function checkoutRefusalMessage(reason: CheckoutRefusalReason): string {
  switch (reason) {
    case "RegistrationClosed":
      return "Registration is closed for this event. Contact the organisation for help.";
    case "PaymentNotRequired":
      return "This event does not require payment. Reload the page to register.";
    case "CheckoutInProgress":
      return "A checkout for this email is already in progress. Complete it or try again shortly.";
    case "TooManyCheckouts":
      return `This email already has ${MAX_PENDING_CHECKOUTS_PER_EMAIL} checkouts in progress. Complete one or try again shortly.`;
    case "TicketUnavailable":
      return "The ticket from your earlier registration is no longer available. Contact the organisation, or open the event in a new tab to register again.";
    case "StripeNotConfigured":
      return "Stripe is not configured. Contact the organisation.";
    default:
      return casesHandled(reason, "Unknown checkout refusal reason");
  }
}

function checkoutUnavailable(
  prep: PaidCheckout,
  reason: CheckoutSessionUnavailableError["reason"],
  stripeSessionId: string | undefined,
): CheckoutSessionUnavailableError {
  return new CheckoutSessionUnavailableError({
    operation: "createCheckout",
    reason,
    checkoutId: prep.checkoutId,
    message: `Checkout cannot use its Stripe session ${stripeSessionId ?? "(none)"}: ${reason}`,
  });
}

/** What a Stripe session came to: a completed Checkout, or whether it can still take or settle a payment. Completes a paid one, and extends the hold of one whose delayed payment is still settling. */
const applySessionPayment = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  session: Stripe.Checkout.Session,
) {
  const completed = yield* Effect.promise(() => completePaidSession(ctx, session));

  if (completed) return completed;

  if (session.status !== "complete") {
    return { kind: session.status === "expired" ? ("closed" as const) : ("open" as const) };
  }

  const paymentIntentId = stripeObjectId(session.payment_intent);

  const status = paymentIntentId
    ? yield* (yield* StripeClient).paymentIntentStatus(paymentIntentId)
    : undefined;

  if (status === "canceled" || status === "requires_payment_method") {
    return { kind: "closed" as const };
  }

  yield* Effect.promise(() =>
    ctx.runMutation(internal.checkouts.lifecycle.markProcessing, { stripeSessionId: session.id }),
  );

  return { kind: "settling" as const };
});

type SessionPayment = Effect.Success<ReturnType<typeof applySessionPayment>>;

/** The Participant's Ticket for a submitted payment, or the success page while it settles or is refunded. */
const submittedPaymentResult = Effect.fnUntraced(function* (
  payment: SessionPayment,
  stripeSessionId: string,
  eventSlug: string,
) {
  if (payment.kind === "registered") {
    return { kind: "registered" as const, accessToken: payment.accessToken };
  }

  const appUrl = yield* Effect.fromResult(getAppUrl());

  return {
    kind: "redirect" as const,
    url: `${appUrl}/events/${eventSlug}/success?cs=${stripeSessionId}`,
  };
});

const startPaidCheckout = Effect.fn("startPaidCheckout")(function* (
  ctx: ActionCtx,
  prep: PaidCheckout,
) {
  const stripe = yield* StripeClient;
  const appUrl = yield* Effect.fromResult(getAppUrl());
  const eventUrl = `${appUrl}/events/${prep.eventSlug}`;

  if (prep.stripeSessionId) {
    const existing = yield* stripe.retrieveCheckoutSession(prep.stripeSessionId);

    if (existing.status === "open" && existing.url)
      return { kind: "redirect" as const, url: existing.url };

    const payment =
      existing.status === "complete" ? yield* applySessionPayment(ctx, existing) : null;

    if (payment && payment.kind !== "closed") {
      return yield* submittedPaymentResult(payment, existing.id, prep.eventSlug);
    }

    if (existing.status === "expired" || payment?.kind === "closed") {
      yield* Effect.promise(() =>
        ctx.runMutation(internal.checkouts.lifecycle.release, {
          checkoutId: prep.checkoutId,
          reason: "expired",
        }),
      );
    }

    return yield* checkoutUnavailable(prep, "SessionClosed", existing.id);
  }

  const session = yield* stripe.createCheckoutSession(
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
      cancel_url: `${eventUrl}/register?checkout=${prep.checkoutId}`,
    },
    prep.checkoutId,
  );

  if (!session.url) {
    yield* Effect.logError(
      "Stripe opened a Checkout without a link to it. Look up the session in the Stripe dashboard.",
      { stripeSessionId: session.id } satisfies LogFields,
    );

    return yield* checkoutUnavailable(prep, "SessionUrlMissing", session.id);
  }

  const url = session.url;

  const attached = yield* Effect.promise(() =>
    retryWriteConflicts(() =>
      ctx.runMutation(internal.checkouts.lifecycle.attachSession, {
        checkoutId: prep.checkoutId,
        stripeSessionId: session.id,
      }),
    ),
  );

  if (attached.superseded) {
    return yield* checkoutUnavailable(prep, "SessionSuperseded", session.id);
  }

  return { kind: "redirect" as const, url };
});

function checkoutConfigError(error: StripeConfigError | AppUrlConfigError): ConvexError<string> {
  return Match.valueTags(error, {
    StripeConfigError: () => new ConvexError("Stripe is not configured. Contact the organisation."),
    AppUrlConfigError: () =>
      new ConvexError("APP_URL is not configured. Contact the organisation."),
  });
}

const CLOSE_CHECKOUT_FAILED_MESSAGE =
  "We could not confirm with Stripe that your earlier checkout is closed. Try again shortly.";

/**
 * Closes the Stripe sessions a submission replaces, stopping at one that was already paid or is settling.
 *
 * @returns That payment's Ticket or success page with its Stripe session ID, or `null` once none can take a payment.
 */
const closeEarlierCheckouts = Effect.fn("closeEarlierCheckouts")(function* (
  ctx: ActionCtx,
  eventSlug: string,
  stripeSessionIds: readonly string[],
) {
  const stripe = yield* StripeClient;

  for (const stripeSessionId of stripeSessionIds) {
    const session = yield* expireOpenSession(stripe, stripeSessionId);

    const payment = yield* applySessionPayment(ctx, session);

    if (payment.kind === "open") return new ConvexError(CLOSE_CHECKOUT_FAILED_MESSAGE);

    if (payment.kind !== "closed") {
      return {
        submitted: yield* submittedPaymentResult(payment, stripeSessionId, eventSlug),
        stripeSessionId,
      };
    }
  }

  return null;
});

/**
 * Prepares a Checkout after checking the Verification code and Allowlist, returning a Ticket
 * access token immediately for free Registrations, a Stripe Checkout URL for paid ones, or a
 * rejection result. An open payment that the submission replaces is closed first.
 *
 * @throws {ConvexError} When Stripe or `APP_URL` is not configured, Stripe cannot start the checkout or confirm the earlier one closed, the Checkout is refused, or its Stripe session can no longer be used.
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
    const prepare = async (closedSessionIds: string[]) =>
      await runConvexAction(
        runWithAllowlist(
          ctx,
          async (allowlistRevision) =>
            await ctx.runMutation(internal.checkouts.lifecycle.prepare, {
              ...args,
              allowlistRevision,
              closedSessionIds,
            }),
        ),
        casesHandled,
      );

    let prep = await prepare([]);

    if (prep.kind === "checkouts-to-close") {
      const { stripeSessionIds } = prep;

      const paid = await runConvexAction(
        closeEarlierCheckouts(ctx, args.eventSlug, stripeSessionIds).pipe(
          Effect.provide(stripeClientLayer),
          Effect.catchTag("StripeRequestError", (error) =>
            Effect.logError(
              "Could not close an earlier Stripe Checkout, so its replacement was not opened. If a Stripe request ID was logged, look it up in the Stripe dashboard; otherwise check Stripe's status and this deployment's connection to Stripe.",
              stripeFailureFields(error),
            ).pipe(Effect.as(new ConvexError(CLOSE_CHECKOUT_FAILED_MESSAGE))),
          ),
        ),
        checkoutConfigError,
      );

      if (paid) {
        if (paid.submitted.kind === "registered") {
          const consumed = await ctx.runMutation(
            internal.checkouts.lifecycle.consumeCodeForPaidCheckout,
            {
              eventId: prep.eventId,
              email: prep.email,
              submissionKey: prep.submissionKey,
              fingerprint: prep.fingerprint,
              verificationCode: args.verificationCode,
              verificationRequest: args.verificationRequest,
              stripeSessionId: paid.stripeSessionId,
            },
          );

          switch (consumed.kind) {
            case "accepted":
              return paid.submitted;
            case "code-rejected":
              return consumed;
            default:
              return casesHandled(consumed, "Unknown verification code consumption outcome");
          }
        }

        return paid.submitted;
      }

      prep = await prepare(stripeSessionIds);
    }

    if (prep.kind === "checkouts-to-close")
      throw new ConvexError(checkoutRefusalMessage("CheckoutInProgress"));

    if (prep.kind === "checkout-refused")
      throw new ConvexError(checkoutRefusalMessage(prep.reason));

    if (prep.kind !== "paid") return prep;

    return await runConvexAction(
      startPaidCheckout(ctx, prep).pipe(
        Effect.provide(stripeClientLayer),
        Effect.catchTags({
          /** A closed or replaced session is a normal answer, and a missing link is already logged. */
          CheckoutSessionUnavailableError: (error) =>
            Effect.succeed(new ConvexError(checkoutUnavailableMessage(error.reason))),
          StripeRequestError: (error) =>
            Effect.logError(
              "Could not start a Stripe Checkout. If a Stripe request ID was logged, look it up in the Stripe dashboard; otherwise check Stripe's status and this deployment's connection to Stripe.",
              stripeFailureFields(error),
            ).pipe(
              Effect.as(
                new ConvexError<string>(
                  "Stripe could not open this checkout. Try again, or contact the organisation if the problem continues.",
                ),
              ),
            ),
        }),
        annotateLogFields({ checkoutId: prep.checkoutId }),
      ),
      checkoutConfigError,
    );
  },
});

const EXPIRE_RETRY_DELAYS_MS = [30_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];

const expireSupersededSessionArgs = {
  stripeSessionId: v.string(),
  stripeExpiresAt: v.number(),
  attempt: v.optional(v.number()),
};

/** Arguments for expiring a superseded Stripe Checkout session, with the retry attempt. */
export type ExpireSupersededSessionArgs = ObjectType<typeof expireSupersededSessionArgs>;

const expireOpenSession = Effect.fnUntraced(function* (
  stripe: IStripeClient,
  stripeSessionId: string,
): Effect.fn.Return<Stripe.Checkout.Session, StripeRequestError> {
  const session = yield* stripe.retrieveCheckoutSession(stripeSessionId);

  if (session.status !== "open") return session;

  return yield* stripe
    .expireCheckoutSession(stripeSessionId)
    .pipe(
      Effect.catchTag("StripeRequestError", (error) =>
        Effect.logWarning(
          "Could not expire an open Stripe session",
          stripeFailureFields(error),
        ).pipe(Effect.andThen(() => stripe.retrieveCheckoutSession(stripeSessionId))),
      ),
    );
});

async function retrySessionExpiry(
  ctx: ActionCtx,
  args: ExpireSupersededSessionArgs,
  failure: LogFields,
): Promise<void> {
  const attempt = args.attempt ?? 0;
  const delayMs = EXPIRE_RETRY_DELAYS_MS[attempt];

  if (delayMs === undefined || Date.now() + delayMs >= args.stripeExpiresAt * 1000) {
    writeLog(
      "error",
      "Gave up expiring a superseded Stripe session. Expire it in the Stripe dashboard to stop it being paid before Stripe expires it at stripeExpiresAt.",
      {
        stripeSessionId: args.stripeSessionId,
        attempts: attempt + 1,
        stripeExpiresAt: args.stripeExpiresAt,
        ...failure,
      },
    );

    return;
  }

  await ctx.scheduler.runAfter(delayMs, internal.checkouts.actions.expireSupersededSession, {
    ...args,
    attempt: attempt + 1,
  });
}

/**
 * Expires a superseded open Stripe Checkout session, completing the Checkout if payment already
 * succeeded before expiry, and retries with backoff while Stripe is unavailable or the session
 * stays open.
 */
export const runSupersededSessionExpiry: (
  ctx: ActionCtx,
  args: ExpireSupersededSessionArgs,
) => Effect.Effect<void, never, StripeClient> = Effect.fn("runSupersededSessionExpiry")(
  function* (ctx: ActionCtx, args: ExpireSupersededSessionArgs) {
    const stripe = yield* StripeClient;
    const expired = yield* Effect.result(expireOpenSession(stripe, args.stripeSessionId));

    if (Result.isFailure(expired)) {
      if (expired.failure.reason === "InvalidRequest") {
        yield* Effect.logError(
          "Not retrying superseded Stripe session expiry. Check the session in the Stripe dashboard and expire it there if it is still open.",
          stripeFailureFields(expired.failure),
        );

        return;
      }

      const failure = stripeFailureFields(expired.failure);

      return yield* Effect.promise(() => retrySessionExpiry(ctx, args, failure));
    }

    const session = expired.success;

    yield* Effect.promise(() => completePaidSession(ctx, session));

    if (session.status !== "open") return;

    yield* Effect.promise(() => retrySessionExpiry(ctx, args, { reason: "SessionStillOpen" }));
  },
  (program, _ctx, { stripeSessionId }) => program.pipe(annotateLogFields({ stripeSessionId })),
);

/**
 * Internal action that runs `runSupersededSessionExpiry` against the configured Stripe client. A
 * missing `STRIPE_SECRET_KEY` is logged once and not retried; Stripe expires the session at
 * `stripeExpiresAt`.
 */
export const expireSupersededSession = internalAction({
  args: expireSupersededSessionArgs,
  handler: async (ctx, args) =>
    await runConvexAction(
      runSupersededSessionExpiry(ctx, args).pipe(
        Effect.provide(stripeClientLayer),
        Effect.catchTag("StripeConfigError", (error) =>
          Effect.logError(
            "Cannot expire a superseded Stripe session because STRIPE_SECRET_KEY is not configured. Set it; Stripe expires the session at stripeExpiresAt.",
            {
              stripeSessionId: args.stripeSessionId,
              stripeExpiresAt: args.stripeExpiresAt,
              reason: error.reason,
            } satisfies LogFields,
          ),
        ),
      ),
      (failure) => casesHandled(failure, "Unhandled Stripe action failure"),
    ),
});

type CheckoutCancellation = Infer<typeof checkoutCancellation>;

const closeCancelledSession = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  stripeSessionId: string,
): Effect.fn.Return<CheckoutCancellation, StripeRequestError, StripeClient> {
  const session = yield* expireOpenSession(yield* StripeClient, stripeSessionId);

  const payment = yield* applySessionPayment(ctx, session);

  if (payment.kind === "open") return { kind: "still-held" };

  if (payment.kind !== "closed") return { kind: "payment-submitted", stripeSessionId };

  yield* Effect.promise(() =>
    ctx.runMutation(internal.checkouts.lifecycle.release, { stripeSessionId, reason: "cancelled" }),
  );

  return { kind: "released" };
});

/**
 * Cancels a Checkout for the submission key that opened it: expires its Stripe session, then
 * releases its Seat hold only once the session can no longer take a payment. A session that was
 * already paid, or whose payment is still settling, keeps its seat.
 *
 * @returns `still-held` when Stripe is unavailable or keeps the session open, or the attempt is throttled; the hold then runs out at its usual expiry.
 */
export const runCheckoutCancellation: (
  ctx: ActionCtx,
  args: { submissionKey: string; checkoutId: string },
) => Effect.Effect<CheckoutCancellation, never, StripeClient> = Effect.fn(
  "runCheckoutCancellation",
)(function* (ctx: ActionCtx, args: { submissionKey: string; checkoutId: string }) {
  const target = yield* Effect.promise(() =>
    ctx.runQuery(internal.checkouts.lifecycle.cancellationTarget, args),
  );

  if (target.kind !== "pending") return target;

  const { stripeSessionId } = target;

  const allowed = yield* Effect.promise(() =>
    ctx.runMutation(internal.checkouts.reconciliation.reserveReconciliation, { stripeSessionId }),
  );

  if (!allowed) return { kind: "still-held" as const };

  return yield* closeCancelledSession(ctx, stripeSessionId).pipe(
    Effect.catchTag("StripeRequestError", (error) =>
      Effect.logWarning(
        "Could not cancel a Stripe Checkout, so its seat stays held until the checkout runs out",
        stripeFailureFields(error),
      ).pipe(Effect.as({ kind: "still-held" as const })),
    ),
    annotateLogFields({ stripeSessionId }),
  );
});

/**
 * Public action that runs `runCheckoutCancellation` for the browser tab that opened the Checkout.
 * The submission key is the only proof of ownership, so it must never appear in a URL. The Checkout
 * ID may: it names which Checkout the cancel link belongs to and cancels nothing without the key.
 */
export const cancelCheckout = publicAction({
  args: { submissionKey: v.string(), checkoutId: v.string() },
  returns: checkoutCancellation,
  handler: async (ctx, args): Promise<CheckoutCancellation> =>
    await runConvexAction(
      runCheckoutCancellation(ctx, args).pipe(Effect.provide(stripeClientLayer)),
      Match.valueTags({ StripeConfigError: () => ({ kind: "still-held" as const }) }),
    ),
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
    writeLog(
      "error",
      'Gave up waiting for an overflow refund to settle. Follow "Recover a failed refund" in docs/stripe-operations.md, and record it with checkouts/lifecycle:markRefunded only once Stripe confirms the full amount was refunded.',
      { checkoutId, stripeRefundId: refundId },
    );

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
    writeLog(
      "error",
      'Stripe could not refund an overflow payment. Follow "Recover a failed refund" in docs/stripe-operations.md, and record it with checkouts/lifecycle:markRefunded only once Stripe confirms the full amount was refunded.',
      { checkoutId, stripeRefundId: refund.id, refundStatus: refund.status },
    );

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

async function retryOverflowRefund(
  ctx: ActionCtx,
  args: OverflowRefundArgs,
  failure: StripeRequestError,
): Promise<void> {
  const attempt = args.attempt ?? 0;
  const delayMs = REFUND_RETRY_DELAYS_MS[attempt];

  if (delayMs === undefined) {
    writeLog(
      "error",
      'Gave up refunding an overflow payment. Follow "Recover a failed refund" in docs/stripe-operations.md, and record it with checkouts/lifecycle:markRefunded only once Stripe confirms the full amount was refunded.',
      {
        checkoutId: args.checkoutId,
        stripeSessionId: args.stripeSessionId,
        attempts: attempt + 1,
        ...stripeFailureFields(failure),
      },
    );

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
) => Effect.Effect<void, never, StripeClient> = Effect.fn("runOverflowRefund")(
  function* (ctx: ActionCtx, args: OverflowRefundArgs) {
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

      yield* Effect.logError(
        "Cannot refund an overflow payment without a PaymentIntent. Find the payment for this Checkout session in the Stripe dashboard and refund it there.",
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
      yield* Effect.logError(
        'Giving up refunding an overflow payment. Follow "Recover a failed refund" in docs/stripe-operations.md, and record it with checkouts/lifecycle:markRefunded only once Stripe confirms the full amount was refunded.',
        stripeFailureFields(failure),
      );

      return yield* markRefundFailed(ctx, args.checkoutId);
    }

    yield* Effect.promise(() => retryOverflowRefund(ctx, args, failure));
  },
  (program, _ctx, { checkoutId, stripeSessionId }) =>
    program.pipe(annotateLogFields({ checkoutId, stripeSessionId })),
);

/**
 * Internal action that runs `runOverflowRefund` against the configured Stripe client, marking the
 * refund failed without retrying when `STRIPE_SECRET_KEY` is missing, because no Stripe call can be
 * made until it is set.
 */
export const refundOverflowPayment = internalAction({
  args: overflowRefundArgs,
  handler: async (ctx, args) =>
    await runConvexAction(
      runOverflowRefund(ctx, args).pipe(
        Effect.provide(stripeClientLayer),
        Effect.catchTag("StripeConfigError", (error) =>
          Effect.logError(
            'Cannot refund an overflow payment because STRIPE_SECRET_KEY is not configured. Set it, then follow "Recover a failed refund" in docs/stripe-operations.md, and record it with checkouts/lifecycle:markRefunded only once Stripe confirms the full amount was refunded.',
            {
              checkoutId: args.checkoutId,
              stripeSessionId: args.stripeSessionId,
              reason: error.reason,
            } satisfies LogFields,
          ).pipe(Effect.andThen(() => markRefundFailed(ctx, args.checkoutId))),
        ),
      ),
      (failure) => casesHandled(failure, "Unhandled Stripe action failure"),
    ),
});

/**
 * Polls Stripe for a pending overflow refund's status, recording settlement or failure on the
 * Checkout and rescheduling checks while still pending.
 */
export const runRefundStatusCheck: (
  ctx: ActionCtx,
  args: RefundStatusArgs,
) => Effect.Effect<void, never, StripeClient> = Effect.fn("runRefundStatusCheck")(
  function* (ctx: ActionCtx, args: RefundStatusArgs) {
    const stripe = yield* StripeClient;
    const refund = yield* Effect.result(stripe.retrieveRefund(args.refundId));

    if (Result.isSuccess(refund)) {
      const settled = refund.success;

      return yield* Effect.promise(() =>
        recordRefundStatus(ctx, args.checkoutId, settled, args.attempt),
      );
    }

    if (refund.failure.reason === "InvalidRequest") {
      yield* Effect.logError(
        'Cannot check an overflow refund. Follow "Recover a failed refund" in docs/stripe-operations.md, and record it with checkouts/lifecycle:markRefunded only once Stripe confirms the full amount was refunded.',
        stripeFailureFields(refund.failure),
      );

      return yield* markRefundFailed(ctx, args.checkoutId);
    }

    yield* Effect.logWarning(
      "Could not check an overflow refund status",
      stripeFailureFields(refund.failure),
    );
    yield* Effect.promise(() =>
      scheduleRefundCheck(ctx, args.checkoutId, args.refundId, args.attempt),
    );
  },
  (program, _ctx, { checkoutId, refundId }) =>
    program.pipe(annotateLogFields({ checkoutId, stripeRefundId: refundId })),
);

/**
 * Internal action that runs `runRefundStatusCheck` against the configured Stripe client. A missing
 * `STRIPE_SECRET_KEY` keeps the status check scheduled, because the refund already exists in
 * Stripe and its outcome is unknown.
 */
export const checkRefundStatus = internalAction({
  args: refundStatusArgs,
  handler: async (ctx, args) =>
    await runConvexAction(
      runRefundStatusCheck(ctx, args).pipe(
        Effect.provide(stripeClientLayer),
        Effect.catchTag("StripeConfigError", (error) =>
          Effect.logError(
            "Cannot check an overflow refund because STRIPE_SECRET_KEY is not configured. Set it so the next scheduled check can read the refund.",
            {
              checkoutId: args.checkoutId,
              stripeRefundId: args.refundId,
              reason: error.reason,
            } satisfies LogFields,
          ).pipe(
            Effect.andThen(() =>
              Effect.promise(() =>
                scheduleRefundCheck(ctx, args.checkoutId, args.refundId, args.attempt),
              ),
            ),
          ),
        ),
      ),
      (failure) => casesHandled(failure, "Unhandled Stripe action failure"),
    ),
});

type ReconciledPayment =
  | "pending"
  | "completed"
  | "refunded"
  | "failed"
  | "unavailable"
  | "refund-failed";

/**
 * Retrieves a Stripe Checkout session, applies its payment and reports the result to the success page.
 *
 * @returns The payment's status, or `StripeRequestError` when Stripe rejects or cannot serve a lookup.
 */
export const reconcileStripeSession: (
  ctx: ActionCtx,
  stripeSessionId: string,
) => Effect.Effect<ReconciledPayment, StripeRequestError, StripeClient> = Effect.fn(
  "reconcileStripeSession",
)(function* (ctx: ActionCtx, stripeSessionId: string) {
  const stripe = yield* StripeClient;

  const payment = yield* applySessionPayment(
    ctx,
    yield* stripe.retrieveCheckoutSession(stripeSessionId),
  );

  switch (payment.kind) {
    case "registered":
      return "completed";
    case "refunded": {
      const status = yield* Effect.promise(() =>
        ctx.runQuery(api.checkouts.lifecycle.statusBySession, { stripeSessionId }),
      );

      return status.status === "refund-failed" ? "refund-failed" : "refunded";
    }

    case "already-completed":
    case "checkout-missing":
    case "event-missing":
      return "unavailable";
    case "closed":
      yield* Effect.promise(() =>
        ctx.runMutation(internal.checkouts.lifecycle.release, {
          stripeSessionId,
          reason: "reconciled",
        }),
      );

      return "failed";
    case "open":
    case "settling":
      return "pending";
    default:
      return casesHandled(payment);
  }
});

/**
 * Rate-limited public action that retrieves a Stripe Checkout session, applies a paid Checkout if
 * not yet completed, and returns `"pending"`, `"completed"`, `"refunded"`, `"refund-failed"`,
 * `"failed"`, or `"unavailable"`.
 *
 * @throws {ConvexError} When Stripe is not configured, unavailable, or rejects the lookup.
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
  handler: async (ctx, { stripeSessionId }): Promise<ReconciledPayment> => {
    if (!stripeSessionId.startsWith("cs_") || stripeSessionId.length > 256) return "unavailable";

    const allowed = await ctx.runMutation(internal.checkouts.reconciliation.reserveReconciliation, {
      stripeSessionId,
    });

    if (!allowed) return "pending";

    return await runConvexAction(
      reconcileStripeSession(ctx, stripeSessionId).pipe(
        Effect.provide(stripeClientLayer),
        Effect.catchTag("StripeRequestError", (error) =>
          Effect.logError(
            "Could not reconcile a Stripe payment. If a Stripe request ID was logged, look it up in the Stripe dashboard; otherwise check Stripe's status and this deployment's connection to Stripe.",
            { stripeSessionId, ...stripeFailureFields(error) } satisfies LogFields,
          ).pipe(
            Effect.as(
              new ConvexError(
                error.reason === "Unavailable"
                  ? "Stripe is unavailable right now. Check the payment status again shortly."
                  : "Stripe could not check this payment. Contact the organisation if your ticket does not arrive.",
              ),
            ),
          ),
        ),
      ),
      Match.valueTags({
        StripeConfigError: () =>
          new ConvexError("Stripe is not configured. Contact the organisation."),
      }),
    );
  },
});
