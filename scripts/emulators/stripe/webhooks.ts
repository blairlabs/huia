/// <reference types="node" />
import { createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Result } from "effect";
import { readLocalConvexSiteUrl } from "../../lib/convex.ts";
import { runScriptEffect } from "../../lib/runScriptEffect.ts";
import { STRIPE_API_VERSION, STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET } from "./config.ts";
import { nowSeconds, randomId } from "./http.ts";
import type { Params } from "./http.ts";

const ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;

function sign(payload: string, secret: string): string {
  const timestamp = nowSeconds();
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");

  return `t=${timestamp},v1=${signature}`;
}

async function deliver(path: string, type: string, payload: string, secret: string) {
  const site = await runScriptEffect(readLocalConvexSiteUrl());

  if (Result.isFailure(site)) {
    console.error(`webhook ${type} not delivered: ${site.failure.message}`);

    return;
  }

  const siteUrl = site.success;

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
    } catch (cause) {
      console.error(
        `webhook ${type} → ${path} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }

    if (attempt < ATTEMPTS) await sleep(RETRY_DELAY_MS * attempt);
  }
}

/** Wraps `object` in a Stripe event envelope and delivers it to the local Convex `/webhooks/stripe` endpoint with up to three signed attempts. */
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
