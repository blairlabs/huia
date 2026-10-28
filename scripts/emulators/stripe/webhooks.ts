/// <reference types="node" />
import { createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { readLocalConvexSiteUrl } from "../../lib/convex.ts";
import { STRIPE_API_VERSION, STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET } from "./config.ts";
import { nowSeconds, randomId, type Params } from "./http.ts";

const ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;

/** The `Stripe-Signature` header: HMAC-SHA256 of `${t}.${payload}` keyed with the secret. */
function sign(payload: string, secret: string): string {
  const timestamp = nowSeconds();
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");

  return `t=${timestamp},v1=${signature}`;
}

/**
 * POSTs a signed payload to a Convex HTTP action. Retries a few times (Stripe
 * retries for days) and logs, but never throws: like Stripe, a failed
 * delivery does not undo the state change that caused it.
 */
async function deliver(path: string, type: string, payload: string, secret: string) {
  const siteUrl = readLocalConvexSiteUrl();

  if (!siteUrl) {
    console.error(`webhook ${type} not delivered: no local Convex backend found`);

    return;
  }

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const response = await fetch(`${siteUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Stripe-Signature": sign(payload, secret) },
        body: payload,
      });

      console.log(`webhook ${type} → ${path} (${response.status})`);

      if (response.ok) return;
    } catch (err) {
      console.error(
        `webhook ${type} → ${path} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (attempt < ATTEMPTS) await sleep(RETRY_DELAY_MS * attempt);
  }
}

/**
 * A v1 snapshot event for a checkout session on the account that owns the API
 * key, delivered to that account's endpoint at /webhooks/stripe.
 */
export async function deliverCheckoutEvent(type: string, object: Params) {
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

  await deliver(
    "/webhooks/stripe",
    type,
    JSON.stringify(event),
    STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET,
  );
}
