import { createServer } from "node:http";
import { it } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { afterEach, beforeEach, expect, vi } from "vite-plus/test";
import { z } from "zod";
import {
  StripeClient,
  StripeConfigError,
  StripeRequestError,
  StripeResponseError,
  stripeClientLayer,
} from "@/convex/checkouts/stripe";

type StripeReply = { status: number; body: string };

const resourceMissing: StripeReply = {
  status: 404,
  body: JSON.stringify({
    error: {
      type: "invalid_request_error",
      code: "resource_missing",
      message: "No such payment_intent",
    },
  }),
};

const paidPaymentIntent = { id: "pi_paid", object: "payment_intent" };

const chargeOnlyDispute = {
  id: "dp_charge_only",
  object: "dispute",
  status: "needs_response",
  amount: 2_500,
  payment_intent: null,
};

const stripeResponses = new Map<
  string,
  { expand: string; unexpanded: StripeReply; expanded: StripeReply }
>([
  [
    "pi_paid",
    {
      expand: "latest_charge",
      unexpanded: {
        status: 200,
        body: JSON.stringify({ ...paidPaymentIntent, latest_charge: "ch_paid" }),
      },
      expanded: {
        status: 200,
        body: JSON.stringify({
          ...paidPaymentIntent,
          latest_charge: {
            id: "ch_paid",
            object: "charge",
            receipt_url: "https://pay.stripe.com/receipts/test",
          },
        }),
      },
    },
  ],
  [
    "pi_odd",
    {
      expand: "latest_charge",
      unexpanded: {
        status: 200,
        body: JSON.stringify({ id: "pi_odd", object: "payment_intent", latest_charge: 42 }),
      },
      expanded: {
        status: 200,
        body: JSON.stringify({ id: "pi_odd", object: "payment_intent", latest_charge: 42 }),
      },
    },
  ],
  [
    "dp_charge_only",
    {
      expand: "charge",
      unexpanded: {
        status: 200,
        body: JSON.stringify({ ...chargeOnlyDispute, charge: "ch_disputed" }),
      },
      expanded: {
        status: 200,
        body: JSON.stringify({
          ...chargeOnlyDispute,
          charge: { id: "ch_disputed", object: "charge", payment_intent: "pi_from_charge" },
        }),
      },
    },
  ],
  ...[
    { id: "dp_null_charge", payment_intent: null },
    { id: "dp_own_payment_intent", payment_intent: "pi_own" },
  ].map(({ id, payment_intent }) => {
    const reply = {
      status: 200,
      body: JSON.stringify({ ...chargeOnlyDispute, id, payment_intent, charge: null }),
    };

    return [id, { expand: "charge", unexpanded: reply, expanded: reply }] as const;
  }),
]);

const unavailable: StripeReply = {
  status: 503,
  body: JSON.stringify({ error: { type: "api_error", message: "Try again later" } }),
};

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const objectId = /^\/v1\/(?:payment_intents|disputes)\/(\w+)$/.exec(url.pathname)?.[1] ?? "";
  const fixture = stripeResponses.get(objectId);
  const expanded = url.searchParams.get("expand[0]") === fixture?.expand;

  const fixtureReply = expanded ? fixture?.expanded : fixture?.unexpanded;
  const reply = objectId === "pi_down" ? unavailable : (fixtureReply ?? resourceMissing);

  response.writeHead(reply.status, {
    "content-type": "application/json",
    "request-id": "req_fixture",
    "stripe-should-retry": "false",
  });
  response.end(reply.body);
});

beforeEach(async () => {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());

  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("STRIPE_API_BASE_URL", `http://127.0.0.1:${port}`);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

function receiptUrl(paymentIntentId: string) {
  return StripeClient.pipe(
    Effect.flatMap((stripe) => stripe.receiptUrl(paymentIntentId)),
    Effect.provide(stripeClientLayer),
  );
}

function retrieveDispute(disputeId: string) {
  return StripeClient.pipe(
    Effect.flatMap((stripe) => stripe.retrieveDispute(disputeId)),
    Effect.provide(stripeClientLayer),
  );
}

it.live("a paid PaymentIntent returns the receipt URL of its latest charge", () =>
  Effect.gen(function* () {
    expect(yield* receiptUrl("pi_paid")).toBe("https://pay.stripe.com/receipts/test");
  }),
);

it.live(
  "Stripe rejections come back as typed request errors with Stripe's code and request ID",
  () =>
    Effect.gen(function* () {
      const missing = yield* Effect.flip(receiptUrl("pi_missing"));

      expect(missing).toBeInstanceOf(StripeRequestError);
      expect(missing).toMatchObject({
        operation: "receiptUrl",
        reason: "InvalidRequest",
        resourceId: "pi_missing",
        code: "resource_missing",
        requestId: "req_fixture",
      });

      const down = yield* Effect.flip(receiptUrl("pi_down"));

      expect(down).toBeInstanceOf(StripeRequestError);
      expect(down).toMatchObject({ reason: "Unavailable", resourceId: "pi_down" });
    }),
);

it.live("a PaymentIntent with an unreadable latest charge is a typed response error", () =>
  Effect.gen(function* () {
    const odd = yield* Effect.flip(receiptUrl("pi_odd"));

    expect(odd).toBeInstanceOf(StripeResponseError);
    expect(odd).toMatchObject({
      operation: "receiptUrl",
      reason: "UnexpectedShape",
      resourceId: "pi_odd",
    });
  }),
);

it.live("a missing secret key fails the Stripe client with a typed config error", () =>
  Effect.gen(function* () {
    vi.stubEnv("STRIPE_SECRET_KEY", " ");

    const unconfigured = yield* Effect.flip(receiptUrl("pi_paid"));

    expect(unconfigured).toBeInstanceOf(StripeConfigError);
    expect(unconfigured).toMatchObject({
      operation: "createStripeClient",
      reason: "SecretKeyMissing",
    });
  }),
);

it.live(
  "a dispute without its own PaymentIntent takes the PaymentIntent of its expanded charge",
  () =>
    Effect.gen(function* () {
      expect(yield* retrieveDispute("dp_charge_only")).toEqual({
        id: "dp_charge_only",
        status: "needs_response",
        amountCents: 2_500,
        paymentIntentId: "pi_from_charge",
      });
    }),
);

it.live("a dispute keeps its own PaymentIntent, and a missing charge leaves no PaymentIntent", () =>
  Effect.gen(function* () {
    expect(yield* retrieveDispute("dp_own_payment_intent")).toMatchObject({
      paymentIntentId: "pi_own",
    });
    expect(yield* retrieveDispute("dp_null_charge")).toMatchObject({
      id: "dp_null_charge",
      paymentIntentId: undefined,
    });
  }),
);

it.live(
  "an invalid emulator URL in a local deployment stops the Stripe client with a defect naming the variable",
  () =>
    Effect.gen(function* () {
      vi.stubEnv("STRIPE_API_BASE_URL", "127.0.0.1:12111");

      const exit = yield* receiptUrl("pi_paid").pipe(Effect.result, Effect.exit);

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
        message: expect.stringContaining("STRIPE_API_BASE_URL is not a valid URL"),
      });
    }),
);
