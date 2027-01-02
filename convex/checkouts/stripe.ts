import { Stripe } from "stripe";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { env } from "@/convex/_generated/server";
import { parseEmulatorUrl } from "@/convex/lib/emulatorUrl";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { STRIPE_API_VERSION } from "@/convex/lib/stripeApiVersion";
import { shouldNeverHappen } from "@/shared/defects";
import type { LogFields } from "@/shared/log-line";

type StripeConfig = NonNullable<ConstructorParameters<typeof Stripe>[1]>;

type StripeOperation =
  | "receiptUrl"
  | "retrieveDispute"
  | "findCheckoutSession"
  | "retrieveCheckoutSession"
  | "expireCheckoutSession"
  | "paymentIntentStatus"
  | "createCheckoutSession"
  | "createRefund"
  | "refundedCents"
  | "retrieveRefund";

/** Failure returned when the Stripe secret key or webhook signing secret is not set. */
export class StripeConfigError extends Data.TaggedError("StripeConfigError")<{
  readonly operation: "createStripeClient" | "verifyWebhookEvent";
  readonly reason: "SecretKeyMissing" | "WebhookSecretMissing";
  readonly message: string;
}> {}

/** Failure returned when Stripe rejects or cannot serve an API request. */
export class StripeRequestError extends Data.TaggedError("StripeRequestError")<{
  readonly operation: StripeOperation;
  readonly reason: "InvalidRequest" | "AccessDenied" | "Unavailable" | "Rejected";
  readonly resourceId: string;
  readonly code: string | undefined;
  readonly requestId: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when a Stripe API response does not have the shape the adapter reads. */
export class StripeResponseError extends Data.TaggedError("StripeResponseError")<{
  readonly operation: StripeOperation;
  readonly reason: "UnexpectedShape";
  readonly resourceId: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Log fields that let an operator find a failed Stripe request in the Stripe dashboard. */
export function stripeFailureFields(error: StripeRequestError | StripeResponseError): LogFields {
  const { operation, reason, resourceId } = error;

  return Match.valueTags(error, {
    StripeRequestError: ({ code, requestId }) => ({
      operation,
      reason,
      resourceId,
      stripeErrorCode: code,
      stripeRequestId: requestId,
    }),
    StripeResponseError: () => ({ operation, reason, resourceId }),
  });
}

/** Failure returned when a Stripe webhook delivery fails signature verification, or its verified body is not JSON. */
export class StripeWebhookVerificationError extends Data.TaggedError(
  "StripeWebhookVerificationError",
)<{
  readonly operation: "verifyWebhookEvent";
  readonly reason: "InvalidSignature" | "InvalidPayload";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Dispute facts read from Stripe, with the PaymentIntent taken from the dispute or its charge. */
export type StripeDisputeFacts = {
  readonly id: string;
  readonly status: string;
  readonly amountCents: number;
  readonly paymentIntentId: string | undefined;
};

/** Refund ID and Stripe refund status, such as `"succeeded"`, `"pending"`, or `"failed"`. */
export type StripeRefund = { readonly id: string; readonly status: string | null };

/** Extracts the string ID from an unexpanded Stripe ID, an expanded object, or `null`. */
export function stripeObjectId(value: string | { id: string } | null): string | undefined {
  return Match.value(value).pipe(
    Match.when(Match.string, (id) => id),
    Match.when({ id: Match.string }, (object) => object.id),
    Match.orElse(() => undefined),
  );
}

function chargePaymentIntentId(charge: string | Stripe.Charge | null): string | undefined {
  return Match.value(charge).pipe(
    Match.when({ object: "charge" }, (expanded) => stripeObjectId(expanded.payment_intent)),
    Match.orElse(() => undefined),
  );
}

function webhookSecretMissing(): StripeConfigError {
  return new StripeConfigError({
    operation: "verifyWebhookEvent",
    reason: "WebhookSecretMissing",
    message: "STRIPE_WEBHOOK_SECRET is not configured.",
  });
}

const decodePaymentIntentReceipt = Schema.decodeUnknownResult(
  Schema.Struct({
    latest_charge: Schema.Union([
      Schema.Struct({ receipt_url: Schema.NullOr(Schema.String) }),
      Schema.String,
      Schema.Null,
    ]),
  }),
);

function receiptUrlFromPaymentIntent(
  paymentIntentId: string,
  paymentIntent: Stripe.PaymentIntent,
): Result.Result<string | null, StripeResponseError> {
  return decodePaymentIntentReceipt(paymentIntent).pipe(
    Result.map(({ latest_charge: charge }) =>
      charge === null || Predicate.isString(charge) ? null : charge.receipt_url,
    ),
    Result.mapError(
      (cause) =>
        new StripeResponseError({
          operation: "receiptUrl",
          reason: "UnexpectedShape",
          resourceId: paymentIntentId,
          message:
            "Stripe returned a PaymentIntent without a readable latest charge, so its receipt URL is unknown.",
          cause,
        }),
    ),
  );
}

const stripeRequestMessages = {
  InvalidRequest: "Stripe rejected the request as invalid.",
  AccessDenied: "Stripe refused the request for this secret key.",
  Unavailable: "Stripe is unavailable or rate limiting requests.",
  Rejected: "Stripe rejected the request.",
} satisfies Record<StripeRequestError["reason"], string>;

function stripeRequestReason(cause: Stripe.errors.StripeError): StripeRequestError["reason"] {
  if (cause instanceof Stripe.errors.StripeInvalidRequestError) return "InvalidRequest";

  if (
    cause instanceof Stripe.errors.StripeAuthenticationError ||
    cause instanceof Stripe.errors.StripePermissionError
  ) {
    return "AccessDenied";
  }

  if (
    cause instanceof Stripe.errors.StripeAPIError ||
    cause instanceof Stripe.errors.StripeConnectionError ||
    cause instanceof Stripe.errors.StripeRateLimitError
  ) {
    return "Unavailable";
  }

  return "Rejected";
}

function stripeRequest<A>(
  operation: StripeOperation,
  resourceId: string,
  send: () => Promise<A>,
): Effect.Effect<A, StripeRequestError> {
  return Effect.tryPromise({
    try: send,
    catch: (cause) => {
      if (!(cause instanceof Stripe.errors.StripeError)) throw cause;

      const reason = stripeRequestReason(cause);

      return new StripeRequestError({
        operation,
        reason,
        resourceId,
        code: cause.code,
        requestId: cause.requestId,
        message: stripeRequestMessages[reason],
        cause,
      });
    },
  });
}

function emulatorHost(): Pick<StripeConfig, "host" | "port" | "protocol"> {
  const baseUrl = env.STRIPE_API_BASE_URL;

  if (!isLocalDeployment() || !baseUrl) return {};

  const endpoint = Result.getOrElse(parseEmulatorUrl("STRIPE_API_BASE_URL", baseUrl), (error) =>
    shouldNeverHappen(error.message),
  );

  return {
    host: endpoint.host,
    port: endpoint.port?.toString(),
    protocol: endpoint.secure ? "https" : "http",
  };
}

function createStripeSdk(secretKey: Redacted.Redacted): Stripe {
  return new Stripe(Redacted.value(secretKey), {
    apiVersion: STRIPE_API_VERSION,
    typescript: true,
    ...emulatorHost(),
  });
}

/** Stripe operations used by Checkout creation and receipts, the Stripe webhook, overflow refunds, session expiry, and payment reconciliation. */
export interface IStripeClient {
  /**
   * Verifies a webhook delivery's signature against `STRIPE_WEBHOOK_SECRET`.
   *
   * @returns The Stripe event, `StripeConfigError` when the webhook secret is missing, or `StripeWebhookVerificationError` when the signature does not verify.
   */
  readonly verifyWebhookEvent: (
    payload: string,
    signature: string,
  ) => Effect.Effect<Stripe.Event, StripeConfigError | StripeWebhookVerificationError>;
  /**
   * Reads the receipt URL of a PaymentIntent's latest charge.
   *
   * @returns The receipt URL, `null` when the latest charge is missing or has no receipt, `StripeRequestError` when Stripe rejects or cannot serve the lookup, or `StripeResponseError` when the PaymentIntent has an unexpected shape.
   */
  readonly receiptUrl: (
    paymentIntentId: string,
  ) => Effect.Effect<string | null, StripeRequestError | StripeResponseError>;
  /**
   * Reads a dispute's status, amount, and PaymentIntent ID, falling back to its charge's PaymentIntent.
   *
   * @returns The dispute facts, or `StripeRequestError` when Stripe rejects or cannot serve the lookup.
   */
  readonly retrieveDispute: (
    disputeId: string,
  ) => Effect.Effect<StripeDisputeFacts, StripeRequestError>;
  /**
   * Finds the Checkout session that created a PaymentIntent.
   *
   * @returns The session, `undefined` when there is none, or `StripeRequestError` when Stripe rejects or cannot serve the lookup.
   */
  readonly findCheckoutSession: (
    paymentIntentId: string,
  ) => Effect.Effect<Stripe.Checkout.Session | undefined, StripeRequestError>;
  /**
   * Reads a Checkout session by ID.
   *
   * @returns The session, or `StripeRequestError` when Stripe rejects or cannot serve the lookup.
   */
  readonly retrieveCheckoutSession: (
    stripeSessionId: string,
  ) => Effect.Effect<Stripe.Checkout.Session, StripeRequestError>;
  /**
   * Creates a full refund of a PaymentIntent; repeating the same idempotency key returns the same refund.
   *
   * @returns The refund, or `StripeRequestError` when Stripe rejects the refund (code `charge_already_refunded` when it was already refunded) or cannot serve the request.
   */
  readonly createRefund: (
    paymentIntentId: string,
    idempotencyKey: string,
  ) => Effect.Effect<StripeRefund, StripeRequestError>;
  /**
   * Adds up a PaymentIntent's refunds as Stripe lists them now, leaving out failed and cancelled ones.
   *
   * @returns The refunded amount in cents, or `StripeRequestError` when Stripe rejects or cannot serve the lookup.
   */
  readonly refundedCents: (paymentIntentId: string) => Effect.Effect<number, StripeRequestError>;
  /**
   * Reads a refund's current status.
   *
   * @returns The refund, or `StripeRequestError` when Stripe rejects or cannot serve the lookup.
   */
  readonly retrieveRefund: (refundId: string) => Effect.Effect<StripeRefund, StripeRequestError>;
  /**
   * Expires an open Checkout session so it can no longer be paid.
   *
   * @returns The expired session, or `StripeRequestError` when Stripe rejects the expiry (for example because the session is no longer open) or cannot serve the request.
   */
  readonly expireCheckoutSession: (
    stripeSessionId: string,
  ) => Effect.Effect<Stripe.Checkout.Session, StripeRequestError>;
  /**
   * Reads a PaymentIntent's status.
   *
   * @returns The status, or `StripeRequestError` when Stripe rejects or cannot serve the lookup.
   */
  readonly paymentIntentStatus: (
    paymentIntentId: string,
  ) => Effect.Effect<Stripe.PaymentIntent.Status, StripeRequestError>;
  /**
   * Creates a hosted Checkout session; repeating the same idempotency key returns the same session.
   *
   * @returns The session, or `StripeRequestError` when Stripe rejects or cannot serve the request.
   */
  readonly createCheckoutSession: (
    params: Stripe.Checkout.SessionCreateParams,
    idempotencyKey: string,
  ) => Effect.Effect<Stripe.Checkout.Session, StripeRequestError>;
}

/** Effect service wrapping the Stripe SDK for Convex actions. */
export class StripeClient extends Context.Service<StripeClient, IStripeClient>()(
  "huia/StripeClient",
) {}

function readSecret(value: string | undefined): Redacted.Redacted | undefined {
  const trimmed = value?.trim();

  return trimmed ? Redacted.make(trimmed) : undefined;
}

/**
 * Production `StripeClient` Layer, built from `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`.
 *
 * @returns Fails to build with `StripeConfigError` when `STRIPE_SECRET_KEY` is missing or blank.
 * @throws {Error} Dies with a defect naming `STRIPE_API_BASE_URL` when a local deployment sets it to an invalid URL.
 */
export const stripeClientLayer = Layer.effect(
  StripeClient,
  Effect.gen(function* () {
    const secretKey = readSecret(env.STRIPE_SECRET_KEY);
    const webhookSecret = readSecret(env.STRIPE_WEBHOOK_SECRET);

    if (!secretKey) {
      return yield* new StripeConfigError({
        operation: "createStripeClient",
        reason: "SecretKeyMissing",
        message: "STRIPE_SECRET_KEY is not configured.",
      });
    }

    const stripe = createStripeSdk(secretKey);

    return StripeClient.of({
      verifyWebhookEvent: Effect.fn("StripeClient.verifyWebhookEvent")(function* (
        payload: string,
        signature: string,
      ) {
        if (!webhookSecret) return yield* webhookSecretMissing();

        return yield* Effect.tryPromise({
          try: async () =>
            await stripe.webhooks.constructEventAsync(
              payload,
              signature,
              Redacted.value(webhookSecret),
            ),
          catch: (cause) => {
            if (cause instanceof SyntaxError) {
              return new StripeWebhookVerificationError({
                operation: "verifyWebhookEvent",
                reason: "InvalidPayload",
                message: "Stripe webhook body passed signature verification but is not JSON.",
                cause,
              });
            }

            if (!(cause instanceof Stripe.errors.StripeSignatureVerificationError)) throw cause;

            return new StripeWebhookVerificationError({
              operation: "verifyWebhookEvent",
              reason: "InvalidSignature",
              message: "Stripe webhook signature did not verify against STRIPE_WEBHOOK_SECRET.",
              cause,
            });
          },
        });
      }),
      receiptUrl: Effect.fn("StripeClient.receiptUrl")(function* (paymentIntentId: string) {
        const paymentIntent = yield* stripeRequest(
          "receiptUrl",
          paymentIntentId,
          async () =>
            await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] }),
        );

        return yield* Effect.fromResult(
          receiptUrlFromPaymentIntent(paymentIntentId, paymentIntent),
        );
      }),
      retrieveDispute: Effect.fn("StripeClient.retrieveDispute")(function* (disputeId: string) {
        const dispute = yield* stripeRequest(
          "retrieveDispute",
          disputeId,
          async () => await stripe.disputes.retrieve(disputeId, { expand: ["charge"] }),
        );

        return {
          id: dispute.id,
          status: dispute.status,
          amountCents: dispute.amount,
          paymentIntentId:
            stripeObjectId(dispute.payment_intent) ?? chargePaymentIntentId(dispute.charge),
        };
      }),
      findCheckoutSession: Effect.fn("StripeClient.findCheckoutSession")(function* (
        paymentIntentId: string,
      ) {
        const sessions = yield* stripeRequest(
          "findCheckoutSession",
          paymentIntentId,
          async () =>
            await stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 1 }),
        );

        return sessions.data[0];
      }),
      retrieveCheckoutSession: (stripeSessionId) =>
        stripeRequest(
          "retrieveCheckoutSession",
          stripeSessionId,
          async () => await stripe.checkout.sessions.retrieve(stripeSessionId),
        ),
      createRefund: Effect.fn("StripeClient.createRefund")(function* (
        paymentIntentId: string,
        idempotencyKey: string,
      ) {
        const refund = yield* stripeRequest(
          "createRefund",
          paymentIntentId,
          async () =>
            await stripe.refunds.create({ payment_intent: paymentIntentId }, { idempotencyKey }),
        );

        return { id: refund.id, status: refund.status };
      }),
      refundedCents: Effect.fn("StripeClient.refundedCents")(function* (paymentIntentId: string) {
        const refunds = yield* stripeRequest(
          "refundedCents",
          paymentIntentId,
          async () =>
            await stripe.refunds
              .list({ payment_intent: paymentIntentId, limit: 100 })
              .autoPagingToArray({ limit: 10_000 }),
        );

        return refunds
          .filter(({ status }) => status !== "failed" && status !== "canceled")
          .reduce((sum, { amount }) => sum + amount, 0);
      }),
      retrieveRefund: Effect.fn("StripeClient.retrieveRefund")(function* (refundId: string) {
        const refund = yield* stripeRequest(
          "retrieveRefund",
          refundId,
          async () => await stripe.refunds.retrieve(refundId),
        );

        return { id: refund.id, status: refund.status };
      }),
      expireCheckoutSession: (stripeSessionId) =>
        stripeRequest(
          "expireCheckoutSession",
          stripeSessionId,
          async () => await stripe.checkout.sessions.expire(stripeSessionId),
        ),
      paymentIntentStatus: Effect.fn("StripeClient.paymentIntentStatus")(function* (
        paymentIntentId: string,
      ) {
        const paymentIntent = yield* stripeRequest(
          "paymentIntentStatus",
          paymentIntentId,
          async () => await stripe.paymentIntents.retrieve(paymentIntentId),
        );

        return paymentIntent.status;
      }),
      createCheckoutSession: (params, idempotencyKey) =>
        stripeRequest(
          "createCheckoutSession",
          idempotencyKey,
          async () => await stripe.checkout.sessions.create(params, { idempotencyKey }),
        ),
    });
  }),
);

function missingStripeObject(operation: StripeOperation, resourceId: string): StripeRequestError {
  return new StripeRequestError({
    operation,
    reason: "InvalidRequest",
    resourceId,
    code: "resource_missing",
    requestId: undefined,
    message: stripeRequestMessages.InvalidRequest,
    cause: undefined,
  });
}

/** `StripeClient` Layer for an empty Stripe account with no webhook endpoint: lookups and writes report missing Stripe objects, and webhook verification reports a missing signing secret. */
export const stripeClientTestLayer = Layer.succeed(
  StripeClient,
  StripeClient.of({
    verifyWebhookEvent: () => Effect.fail(webhookSecretMissing()),
    receiptUrl: (id) => Effect.fail(missingStripeObject("receiptUrl", id)),
    retrieveDispute: (id) => Effect.fail(missingStripeObject("retrieveDispute", id)),
    findCheckoutSession: () => Effect.undefined,
    retrieveCheckoutSession: (id) =>
      Effect.fail(missingStripeObject("retrieveCheckoutSession", id)),
    createRefund: (id) => Effect.fail(missingStripeObject("createRefund", id)),
    refundedCents: (id) => Effect.fail(missingStripeObject("refundedCents", id)),
    retrieveRefund: (id) => Effect.fail(missingStripeObject("retrieveRefund", id)),
    expireCheckoutSession: (id) => Effect.fail(missingStripeObject("expireCheckoutSession", id)),
    paymentIntentStatus: (id) => Effect.fail(missingStripeObject("paymentIntentStatus", id)),
    createCheckoutSession: (_params, idempotencyKey) =>
      Effect.fail(missingStripeObject("createCheckoutSession", idempotencyKey)),
  }),
);
