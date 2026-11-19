/// <reference types="vite/client" />
import { Stripe } from "stripe";
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertEvent,
  insertOrganization,
  nextSubmissionKey,
  prepareVerified,
} from "@/convex/test/trestleFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function setupCheckout() {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return await insertEvent(ctx, { orgId: org._id, ticketPriceCents: 2500 });
  });

  const prepared = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Buyer",
    attendeeEmail: "buyer@example.com",
    answers: {},
    submissionKey: nextSubmissionKey(),
  });

  if (prepared.kind !== "paid") throw new Error("Expected paid Checkout");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_test_reconcile",
  });

  return { t, event, prepared };
}

test("completion reports missing records so the webhook can request a retry", async () => {
  const t = convexTest(schema, modules);
  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_missing" }),
  ).toBeNull();
});

test("page and webhook completion attempts create one Registration and store the PaymentIntent", async () => {
  const { t, prepared } = await setupCheckout();
  const args = { stripeSessionId: "cs_test_reconcile", stripePaymentIntentId: "pi_test_reconcile" };
  const first = await t.mutation(internal.checkouts.lifecycle.complete, args);
  const duplicate = await t.mutation(internal.checkouts.lifecycle.complete, args);
  expect(duplicate).toEqual(first);

  const current = await t.run(async (ctx) => ({
    registrations: await ctx.db.query("registrations").take(10),
    checkout: await ctx.db.get("checkoutSessions", prepared.checkoutId),
  }));

  expect(current.registrations).toHaveLength(1);
  expect(current.checkout?.stripePaymentIntentId).toBe(args.stripePaymentIntentId);
});

test("overflow completion also stores the PaymentIntent", async () => {
  const { t, prepared, event } = await setupCheckout();
  await t.run(
    async (ctx) => await ctx.db.patch("events", event._id, { capacity: 1, registeredCount: 1 }),
  );
  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId: "cs_test_reconcile",
      stripePaymentIntentId: "pi_overflow",
    }),
  ).toEqual({ refunded: true });
  expect(
    (await t.run(async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId)))
      ?.stripePaymentIntentId,
  ).toBe("pi_overflow");
});

test("reconciliation throttles one Checkout and permits another check after 15 seconds", async () => {
  const { t } = await setupCheckout();
  const args = { stripeSessionId: "cs_test_reconcile" };
  expect(await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, args)).toBe(
    true,
  );
  expect(await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, args)).toBe(
    false,
  );
  vi.advanceTimersByTime(15_001);
  expect(await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, args)).toBe(
    true,
  );
});

test("made-up Session IDs cannot consume other buyers' reconciliation capacity", async () => {
  const { t } = await setupCheckout();

  for (let attempt = 0; attempt < 50; attempt++) {
    expect(
      await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, {
        stripeSessionId: `cs_made_up_${attempt}`,
      }),
    ).toBe(false);
  }

  expect(
    await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, {
      stripeSessionId: "cs_test_reconcile",
    }),
  ).toBe(true);
});

test("foreign Sessions are ignored while a known local Session remains owned", async () => {
  const { t } = await setupCheckout();
  expect(
    await t.query(internal.checkouts.lifecycle.ownsStripeSession, {
      stripeSessionId: "cs_foreign",
    }),
  ).toBe(false);
  expect(
    await t.query(internal.checkouts.lifecycle.ownsStripeSession, {
      stripeSessionId: "cs_test_reconcile",
    }),
  ).toBe(true);
  expect(
    await t.query(internal.checkouts.lifecycle.ownsStripeSession, {
      stripeSessionId: "cs_foreign",
      deployment: "https://another-deployment.convex.cloud",
    }),
  ).toBe(false);
});

test("a current deployment marker preserves retries even when its Checkout is missing", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://this-deployment.convex.cloud");
  const t = convexTest(schema, modules);
  expect(
    await t.query(internal.checkouts.lifecycle.ownsStripeSession, {
      stripeSessionId: "cs_missing",
      deployment: "https://this-deployment.convex.cloud",
    }),
  ).toBe(true);
});

function paidWebhookRequest(stripeSessionId: string, deployment?: string): RequestInit {
  const payload = JSON.stringify({
    id: "evt_payment_proof",
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: stripeSessionId,
        object: "checkout.session",
        status: "complete",
        payment_status: "paid",
        payment_intent: "pi_payment_proof",
        metadata: deployment ? { trestleDeployment: deployment } : {},
      },
    },
  });

  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_fixture",
  });

  return { method: "POST", headers: { "stripe-signature": signature }, body: payload };
}

test("a signed foreign payment is acknowledged without a Checkout record", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  const t = convexTest(schema, modules);
  const response = await t.fetch("/webhooks/stripe", paidWebhookRequest("cs_foreign_payment"));
  expect(response.status).toBe(200);
});

test("a signed owned payment with missing records fails so Stripe retries and the error is reported", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  vi.stubEnv("CONVEX_CLOUD_URL", "https://this-deployment.convex.cloud");
  const t = convexTest(schema, modules);

  await expect(
    t.fetch(
      "/webhooks/stripe",
      paidWebhookRequest("cs_missing_own_payment", "https://this-deployment.convex.cloud"),
    ),
  ).rejects.toThrow("Checkout or Event not found");
});

test("a known legacy Checkout whose Event is missing fails so Stripe retries", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  const { t, event } = await setupCheckout();
  await t.run(async (ctx) => await ctx.db.delete("events", event._id));

  await expect(
    t.fetch("/webhooks/stripe", paidWebhookRequest("cs_test_reconcile")),
  ).rejects.toThrow("Checkout or Event not found");
});

test("a missing webhook secret fails loudly instead of rejecting every payment quietly", async () => {
  const t = convexTest(schema, modules);

  await expect(t.fetch("/webhooks/stripe", paidWebhookRequest("cs_unconfigured"))).rejects.toThrow(
    "STRIPE_WEBHOOK_SECRET is not configured",
  );
});

test("a bad signature is rejected quietly", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_other");
  const t = convexTest(schema, modules);
  const response = await t.fetch("/webhooks/stripe", paidWebhookRequest("cs_forged"));

  expect(response.status).toBe(400);
});
