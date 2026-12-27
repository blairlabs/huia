import { createHmac } from "node:crypto";
import { Console, Context, Effect, Fiber, FileSystem, Layer } from "effect";
import { FetchHttpClient, HttpBody, HttpClient } from "effect/http";
import { NodeServices } from "@effect/platform-node";
import { readLocalConvexSiteUrl } from "../../lib/convex.ts";
import { loopbackUrl } from "../../lib/urls.ts";
import { STRIPE_API_VERSION } from "../../../convex/lib/stripeApiVersion.ts";
import { STRIPE_WEBHOOK_PATH } from "../../../shared/stripe-webhook.ts";
import { STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET, STRIPE_EMULATOR_WEBHOOK_PORT } from "./config.ts";
import { nowSeconds, randomId } from "./http.ts";
import type { Params } from "./http.ts";

const ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;

/** Stripe events sent to the local Convex backend. */
export interface ICheckoutWebhooks {
  /**
   * Wraps `object` in a Stripe event envelope and delivers it to `/webhooks/stripe` with up to three signed attempts, logging each one.
   *
   * The delivery belongs to the emulator, not the caller: interrupting the caller leaves it running, and closing the emulator stops it.
   *
   * @returns Nothing once the backend accepts the event or the attempts run out; a failed delivery is only logged.
   */
  readonly deliver: (type: string, object: Params) => Effect.Effect<void>;
}

/** Effect service that sends the Stripe emulator's webhooks. */
export class CheckoutWebhooks extends Context.Service<CheckoutWebhooks, ICheckoutWebhooks>()(
  "huia/scripts/CheckoutWebhooks",
) {}

function sign(payload: string): string {
  const timestamp = nowSeconds();

  const signature = createHmac("sha256", STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET)
    .update(`${timestamp}.${payload}`)
    .digest("hex");

  return `t=${timestamp},v1=${signature}`;
}

/** Builds the `CheckoutWebhooks` service, whose deliveries run in the surrounding scope. */
export const makeCheckoutWebhooks = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  const fs = yield* FileSystem.FileSystem;
  const scope = yield* Effect.scope;

  /** Posts `payload` once and returns whether the backend accepted it. */
  const attemptDelivery = (siteUrl: string, type: string, payload: string) =>
    client
      .post(`${siteUrl}${STRIPE_WEBHOOK_PATH}`, {
        headers: { "Stripe-Signature": sign(payload) },
        body: HttpBody.text(payload, "application/json"),
      })
      .pipe(
        Effect.tap(({ status }) =>
          Console.log(`webhook ${type} → ${STRIPE_WEBHOOK_PATH} (${status})`),
        ),
        Effect.map(({ status }) => status >= 200 && status < 300),
        Effect.catchTag("HttpClientError", (error) =>
          Effect.as(
            Console.error(`webhook ${type} → ${STRIPE_WEBHOOK_PATH} failed: ${error.message}`),
            false,
          ),
        ),
      );

  const deliverWithRetries = Effect.fnUntraced(
    function* (type: string, payload: string) {
      const siteUrl =
        STRIPE_EMULATOR_WEBHOOK_PORT === undefined
          ? yield* readLocalConvexSiteUrl().pipe(Effect.provideService(FileSystem.FileSystem, fs))
          : loopbackUrl(Number(STRIPE_EMULATOR_WEBHOOK_PORT));

      if (!siteUrl) {
        yield* Console.error(`webhook ${type} not delivered: no local Convex backend found`);

        return;
      }

      for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        if (yield* attemptDelivery(siteUrl, type, payload)) return;

        if (attempt < ATTEMPTS) yield* Effect.sleep(RETRY_DELAY_MS * attempt);
      }
    },
    (delivery, type) =>
      Effect.catchTag(delivery, "ConvexLocalConfigError", ({ message }) =>
        Console.error(`webhook ${type} not delivered: ${message}`),
      ),
  );

  return CheckoutWebhooks.of({
    deliver: Effect.fn("CheckoutWebhooks.deliver")(function* (type, object) {
      const event = {
        id: randomId("evt", 24),
        object: "event",
        api_version: STRIPE_API_VERSION,
        created: nowSeconds(),
        data: { object },
        livemode: false,
        pending_webhooks: 1,
        request: { id: null, idempotency_key: null },
        type,
      };

      const delivery = yield* Effect.forkIn(deliverWithRetries(type, JSON.stringify(event)), scope);

      yield* Effect.interruptible(Fiber.join(delivery));
    }),
  });
});

/** `CheckoutWebhooks` Layer built by `makeCheckoutWebhooks`; it needs an `HttpClient` and `FileSystem`. */
export const checkoutWebhooksLayerWithoutDependencies = Layer.effect(
  CheckoutWebhooks,
  makeCheckoutWebhooks,
);

/** Production `CheckoutWebhooks` Layer that sends with `fetch`. */
export const checkoutWebhooksLayer = checkoutWebhooksLayerWithoutDependencies.pipe(
  Layer.provide(Layer.merge(FetchHttpClient.layer, NodeServices.layer)),
);

/** `CheckoutWebhooks` Layer that accepts every event and sends nothing. */
export const checkoutWebhooksTestLayer = Layer.succeed(CheckoutWebhooks, {
  deliver: () => Effect.void,
});
