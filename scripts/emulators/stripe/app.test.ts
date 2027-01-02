import { NodeHttpServer } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { Deferred, Effect, FileSystem, Layer, Predicate } from "effect";
import { HttpClient, HttpClientResponse, HttpServer } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";
import { shouldNeverHappen } from "../../../shared/defects.ts";
import { isRecord } from "../../lib/json.ts";
import { serveStripeEmulator } from "./app.ts";
import { STRIPE_EMULATOR_SECRET_KEY } from "./config.ts";
import { checkoutWebhooksLayerWithoutDependencies, checkoutWebhooksTestLayer } from "./webhooks.ts";
import type { CheckoutWebhooks } from "./webhooks.ts";

type SendInit = Omit<RequestInit, "headers"> & { headers?: Record<string, string> };

type Send = (method: string, path: string, init?: SendInit) => Effect.Effect<Response>;

/** Serves the emulator with `webhooks` on a free port while `use` sends it requests. */
const withEmulator = Effect.fnUntraced(
  function* (_webhooks: Layer.Layer<CheckoutWebhooks>, use: (send: Send) => Effect.Effect<void>) {
    yield* serveStripeEmulator("http://127.0.0.1");
    const origin = yield* HttpServer.addressFormattedWith(Effect.succeed);

    yield* use((method, path, init) =>
      Effect.promise(() =>
        fetch(`${origin}${path}`, {
          method,
          redirect: "manual",
          ...init,
          headers: { authorization: `Bearer ${STRIPE_EMULATOR_SECRET_KEY}`, ...init?.headers },
        }),
      ),
    );
  },
  Effect.scoped,
  (served, webhooks) => Effect.provide(served, Layer.merge(NodeHttpServer.layerTest, webhooks)),
);

const json = (response: Response): Effect.Effect<unknown> => Effect.promise(() => response.json());

const createSession = Effect.fnUntraced(function* (send: Send, headers?: Record<string, string>) {
  const response = yield* send("POST", "/v1/checkout/sessions", {
    headers,
    body: new URLSearchParams({
      mode: "payment",
      success_url: "http://app.test/done?session={CHECKOUT_SESSION_ID}",
      "line_items[0][price_data][currency]": "NZD",
      "line_items[0][price_data][unit_amount]": "2500",
      "line_items[0][price_data][product_data][name]": "Woodworking",
    }),
  });

  const session = yield* json(response);

  return isRecord(session) && Predicate.isString(session.id)
    ? session.id
    : shouldNeverHappen("The emulator did not create a Checkout Session");
});

it.live("a Checkout Session can be paid, read back and disputed", () =>
  withEmulator(
    checkoutWebhooksTestLayer,
    Effect.fnUntraced(function* (send) {
      const id = yield* createSession(send);
      const checkout = yield* send("GET", `/checkout/${id}`);
      expect(yield* Effect.promise(() => checkout.text())).toContain(
        `action="/checkout/${id}/pay"`,
      );

      const paid = yield* send("POST", `/checkout/${id}/pay`);
      expect(paid.status).toBe(303);
      expect(paid.headers.get("location")).toBe(`http://app.test/done?session=${id}`);

      expect(yield* json(yield* send("GET", `/v1/checkout/sessions/${id}`))).toMatchObject({
        status: "complete",
        payment_status: "paid",
        amount_total: 2500,
      });

      expect(yield* json(yield* send("POST", `/checkout/${id}/dispute/won`))).toMatchObject({
        object: "dispute",
        status: "won",
      });
    }),
  ),
);

it.live("a paid Checkout Session can be refunded in parts, and only once in full", () =>
  withEmulator(
    checkoutWebhooksTestLayer,
    Effect.fnUntraced(function* (send) {
      const id = yield* createSession(send);
      yield* send("POST", `/checkout/${id}/pay`);

      const refund = yield* json(
        yield* send("POST", `/checkout/${id}/refund`, {
          body: new URLSearchParams({ amount: "1000" }),
        }),
      );

      expect(refund).toMatchObject({ object: "refund", amount: 1000, status: "succeeded" });

      const paymentIntent =
        isRecord(refund) && Predicate.isString(refund.payment_intent)
          ? refund.payment_intent
          : shouldNeverHappen("The emulator refund names no PaymentIntent");

      expect(
        yield* json(yield* send("GET", `/v1/refunds?payment_intent=${paymentIntent}`)),
      ).toMatchObject({ data: [refund], has_more: false });
      expect(yield* json(yield* send("GET", "/v1/refunds?payment_intent=pi_other"))).toMatchObject({
        data: [],
      });

      expect(yield* json(yield* send("POST", `/checkout/${id}/refund`))).toMatchObject({
        amount: 1500,
      });
      expect(yield* json(yield* send("POST", `/checkout/${id}/refund`))).toMatchObject({
        error: { code: "charge_already_refunded" },
      });
    }),
  ),
);

it.live("the API expires an open Checkout Session once, and refuses one that is not open", () =>
  withEmulator(
    checkoutWebhooksTestLayer,
    Effect.fnUntraced(function* (send) {
      const id = yield* createSession(send);
      const expired = yield* send("POST", `/v1/checkout/sessions/${id}/expire`);

      expect(expired.status).toBe(200);
      expect(yield* json(expired)).toMatchObject({ id, status: "expired", url: null });

      yield* send("POST", `/checkout/${id}/pay`);
      expect(yield* json(yield* send("GET", `/v1/checkout/sessions/${id}`))).toMatchObject({
        status: "expired",
        payment_status: "unpaid",
      });

      const again = yield* send("POST", `/v1/checkout/sessions/${id}/expire`);

      expect(again.status).toBe(400);
      expect(yield* json(again)).toMatchObject({ error: { type: "invalid_request_error" } });
    }),
  ),
);

it.live("an Idempotency-Key replays the first Checkout Session", () =>
  withEmulator(
    checkoutWebhooksTestLayer,
    Effect.fnUntraced(function* (send) {
      const headers = { "Idempotency-Key": "app-test-replay" };

      expect(yield* createSession(send, headers)).toBe(yield* createSession(send, headers));
    }),
  ),
);

it.live("only exact paths reach a route", () =>
  withEmulator(
    checkoutWebhooksTestLayer,
    Effect.fnUntraced(function* (send) {
      const longId = "x".repeat(150);

      for (const [path, message] of [
        ["/v1/refunds/re_1/", "Unrecognized request URL"],
        ["/v1/refunds/", "Unrecognized request URL"],
        ["/v1//refunds/re_1", "Unrecognized request URL"],
        ["/v1/REFUNDS/re_1", "Unrecognized request URL"],
        ["/v1/refunds/re%201", "No such refund: 're 1'"],
        [`/v1/refunds/${longId}`, `No such refund: '${longId}'`],
      ] as const) {
        const response = yield* send("GET", path);

        expect(response.status).toBe(404);
        expect(yield* json(response)).toMatchObject({
          error: { message: expect.stringContaining(message) },
        });
      }
    }),
  ),
);

it.live("a webhook is retried until accepted after the client that triggered it disconnects", () =>
  Effect.gen(function* () {
    const signatures: (string | undefined)[] = [];
    const started = Deferred.makeUnsafe<void>();
    const disconnected = Deferred.makeUnsafe<void>();
    const accepted = Deferred.makeUnsafe<void>();

    const backend = HttpClient.make((request) =>
      Effect.gen(function* () {
        signatures.push(request.headers["stripe-signature"]);
        const isFirst = signatures.length === 1;

        if (isFirst) {
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(disconnected);
        } else {
          yield* Deferred.succeed(accepted, undefined);
        }

        return HttpClientResponse.fromWeb(
          request,
          new Response(null, { status: isFirst ? 500 : 200 }),
        );
      }),
    );

    const localConvex = FileSystem.layerNoop({
      exists: () => Effect.succeed(true),
      readFileString: () =>
        Effect.succeed(JSON.stringify({ ports: { cloud: 3210, site: 3211 }, adminKey: "key" })),
    });

    const webhooks = checkoutWebhooksLayerWithoutDependencies.pipe(
      Layer.provide(Layer.merge(Layer.succeed(HttpClient.HttpClient, backend), localConvex)),
    );

    /** The retry waits on the test clock; the requests take real time. */
    const retryWaiting = TestClock.testClockWith((clock) =>
      Effect.sync(() => clock.stateUnsafe().sleeps.length > 0),
    );

    yield* withEmulator(
      Layer.merge(webhooks, TestClock.layer()),
      Effect.fnUntraced(function* (send) {
        const id = yield* createSession(send);
        // eslint-disable-next-line effecttsgo/abort-controller-in-effect -- stands in for the browser, which disconnects while the server's fiber keeps running.
        const client = new AbortController();

        yield* Effect.forkChild(
          Effect.exit(send("POST", `/checkout/${id}/pay`, { signal: client.signal })),
        );
        yield* Deferred.await(started);
        client.abort();
        yield* send("GET", "/");
        yield* Deferred.succeed(disconnected, undefined);

        while (!(yield* retryWaiting)) yield* TestClock.withLive(Effect.sleep("1 millis"));

        yield* TestClock.adjust("1 second");
        yield* Deferred.await(accepted);
      }),
    );

    expect(signatures).toEqual([
      expect.stringMatching(/^t=\d+,v1=[0-9a-f]{64}$/),
      expect.stringMatching(/^t=\d+,v1=[0-9a-f]{64}$/),
    ]);
  }),
);
