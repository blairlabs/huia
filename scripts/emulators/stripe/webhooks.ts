/// <reference types="node" />
import { createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { readLocalConvexSiteUrl } from "../../lib/convex.ts";
import {
  STRIPE_API_VERSION,
  STRIPE_EMULATOR_ACCOUNTS_WEBHOOK_SECRET,
  STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET,
} from "./config.ts";
import { nowSeconds, randomId } from "./http.ts";
import type { V2Event } from "./store.ts";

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
      console.error(`webhook ${type} → ${path} failed: ${(err as Error).message}`);
    }
    if (attempt < ATTEMPTS) await sleep(RETRY_DELAY_MS * attempt);
  }
}

/**
 * A v1 snapshot event from a connected account, as a Connect webhook endpoint
 * receives it (`account` names the connected account). Lectern's checkout
 * endpoint at /webhooks/stripe is that Connect endpoint.
 */
export async function deliverConnectEvent(type: string, account: string, object: object) {
  const event = {
    id: randomId("evt", 24),
    object: "event",
    account,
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

/**
 * A v2 thin event notification, as an event destination for the platform's
 * own events receives it: no object snapshot, just `related_object`, which
 * the handler fetches. The full event stays retrievable at /v2/core/events/:id.
 */
export async function deliverThinEvent(event: V2Event) {
  const { data: _data, ...notification } = event;
  await deliver(
    "/webhooks/stripe/accounts",
    event.type,
    JSON.stringify(notification),
    STRIPE_EMULATOR_ACCOUNTS_WEBHOOK_SECRET,
  );
}
