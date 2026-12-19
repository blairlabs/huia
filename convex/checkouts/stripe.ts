import { Stripe } from "stripe";
import { ConvexError } from "convex/values";
import { Context, Data, Effect, Layer, Redacted, Result } from "effect";
import { z } from "zod";
import { env } from "@/convex/_generated/server";
import { parseEmulatorUrl } from "@/convex/lib/emulatorUrl";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { STRIPE_API_VERSION } from "@/convex/lib/stripeApiVersion";

type StripeConfig = NonNullable<ConstructorParameters<typeof Stripe>[1]>;

type StripeOperation = "receiptUrl";

/** Failure returned when the Stripe secret key is not set. */
export class StripeConfigError extends Data.TaggedError("StripeConfigError")<{
  readonly operation: "createStripeClient";
  readonly reason: "SecretKeyMissing";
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

const paymentIntentReceiptSchema = z.object({
  latest_charge: z.union([
    z.object({ receipt_url: z.string().nullable() }).transform((charge) => charge.receipt_url),
    z.string().transform(() => null),
    z.null().transform(() => null),
  ]),
});

function receiptUrlFromPaymentIntent(
  paymentIntentId: string,
  paymentIntent: Stripe.PaymentIntent,
): Result.Result<string | null, StripeResponseError> {
  const parsed = paymentIntentReceiptSchema.safeParse(paymentIntent);

  if (parsed.success) return Result.succeed(parsed.data.latest_charge);

  return Result.fail(
    new StripeResponseError({
      operation: "receiptUrl",
      reason: "UnexpectedShape",
      resourceId: paymentIntentId,
      message:
        "Stripe returned a PaymentIntent without a readable latest charge, so its receipt URL is unknown. Inspect the PaymentIntent in the Stripe dashboard.",
      cause: parsed.error,
    }),
  );
}

const stripeRequestMessages = {
  InvalidRequest:
    "Stripe rejected the request as invalid. Check that the Stripe object exists in this Stripe account before retrying.",
  AccessDenied:
    "Stripe refused the request for this secret key. Check STRIPE_SECRET_KEY and its permissions, then retry.",
  Unavailable: "Stripe is unavailable or rate limiting requests. Retry the request shortly.",
  Rejected:
    "Stripe rejected the request. Look up the Stripe request ID in the Stripe dashboard before retrying.",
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
  const endpoint = isLocalDeployment() ? parseEmulatorUrl(env.STRIPE_API_BASE_URL) : undefined;

  if (!endpoint) return {};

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

/**
 * Instantiates a configured Stripe client using `STRIPE_SECRET_KEY`, routing requests to
 * `STRIPE_API_BASE_URL` in local deployments.
 *
 * @throws {ConvexError} When `STRIPE_SECRET_KEY` is not set.
 */
export function getStripe(): Stripe {
  const key = env.STRIPE_SECRET_KEY;

  if (!key) throw new ConvexError("Stripe is not configured");

  return createStripeSdk(Redacted.make(key));
}

/** Stripe operations used by Checkout receipts. */
export interface IStripeClient {
  /**
   * Reads the receipt URL of a PaymentIntent's latest charge.
   *
   * @returns The receipt URL, `null` when the latest charge is missing or has no receipt, `StripeRequestError` when Stripe rejects or cannot serve the lookup, or `StripeResponseError` when the PaymentIntent has an unexpected shape.
   */
  readonly receiptUrl: (
    paymentIntentId: string,
  ) => Effect.Effect<string | null, StripeRequestError | StripeResponseError>;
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
 * Builds the `StripeClient` from `STRIPE_SECRET_KEY`.
 *
 * @returns The client, or fails with `StripeConfigError` when `STRIPE_SECRET_KEY` is missing or blank.
 */
export const makeStripeClient = Effect.gen(function* () {
  const secretKey = readSecret(env.STRIPE_SECRET_KEY);

  if (!secretKey) {
    return yield* new StripeConfigError({
      operation: "createStripeClient",
      reason: "SecretKeyMissing",
      message: "STRIPE_SECRET_KEY is not configured. Set it on the Convex deployment.",
    });
  }

  const stripe = createStripeSdk(secretKey);

  return StripeClient.of({
    receiptUrl: Effect.fn("StripeClient.receiptUrl")(function* (paymentIntentId: string) {
      const paymentIntent = yield* stripeRequest(
        "receiptUrl",
        paymentIntentId,
        async () =>
          await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] }),
      );

      return yield* Effect.fromResult(receiptUrlFromPaymentIntent(paymentIntentId, paymentIntent));
    }),
  });
});

/**
 * `StripeClient` Layer built by `makeStripeClient`; it has no Effect service dependencies.
 *
 * @returns Fails to build with `StripeConfigError` when `STRIPE_SECRET_KEY` is missing or blank.
 */
export const stripeClientLayerWithoutDependencies = Layer.effect(StripeClient, makeStripeClient);

/**
 * Production `StripeClient` Layer.
 *
 * @returns Fails to build with `StripeConfigError` when `STRIPE_SECRET_KEY` is missing or blank.
 */
export const stripeClientLayer = stripeClientLayerWithoutDependencies;
