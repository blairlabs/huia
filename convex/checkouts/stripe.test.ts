import { createServer } from "node:http";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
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

const stripeResponses = new Map<string, { unexpanded: StripeReply; expanded: StripeReply }>([
  [
    "pi_paid",
    {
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
]);

const unavailable: StripeReply = {
  status: 503,
  body: JSON.stringify({ error: { type: "api_error", message: "Try again later" } }),
};

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const paymentIntentId = /^\/v1\/payment_intents\/(\w+)$/.exec(url.pathname)?.[1] ?? "";
  const fixture = stripeResponses.get(paymentIntentId);
  const expanded = url.searchParams.get("expand[0]") === "latest_charge";

  const fixtureReply = expanded ? fixture?.expanded : fixture?.unexpanded;
  const reply = paymentIntentId === "pi_down" ? unavailable : (fixtureReply ?? resourceMissing);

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

async function receiptUrl(paymentIntentId: string) {
  return await Effect.runPromise(
    StripeClient.pipe(
      Effect.flatMap((stripe) => stripe.receiptUrl(paymentIntentId)),
      Effect.provide(stripeClientLayer),
      Effect.result,
    ),
  );
}

async function receiptFailure(paymentIntentId: string) {
  const result = await receiptUrl(paymentIntentId);

  return Result.isFailure(result) ? result.failure : null;
}

test("a paid PaymentIntent returns the receipt URL of its latest charge", async () => {
  expect(await receiptUrl("pi_paid")).toEqual(
    Result.succeed("https://pay.stripe.com/receipts/test"),
  );
});

test("Stripe rejections come back as typed request errors with Stripe's code and request ID", async () => {
  const missing = await receiptFailure("pi_missing");

  expect(missing).toBeInstanceOf(StripeRequestError);
  expect(missing).toMatchObject({
    operation: "receiptUrl",
    reason: "InvalidRequest",
    resourceId: "pi_missing",
    code: "resource_missing",
    requestId: "req_fixture",
  });

  const down = await receiptFailure("pi_down");

  expect(down).toBeInstanceOf(StripeRequestError);
  expect(down).toMatchObject({ reason: "Unavailable", resourceId: "pi_down" });
});

test("a PaymentIntent with an unreadable latest charge is a typed response error", async () => {
  const odd = await receiptFailure("pi_odd");

  expect(odd).toBeInstanceOf(StripeResponseError);
  expect(odd).toMatchObject({
    operation: "receiptUrl",
    reason: "UnexpectedShape",
    resourceId: "pi_odd",
  });
});

test("a missing secret key fails the Stripe client with a typed config error", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", " ");

  const unconfigured = await receiptFailure("pi_paid");

  expect(unconfigured).toBeInstanceOf(StripeConfigError);
  expect(unconfigured).toMatchObject({
    operation: "createStripeClient",
    reason: "SecretKeyMissing",
  });
});
