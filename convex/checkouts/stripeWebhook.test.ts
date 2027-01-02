/// <reference types="vite/client" />
import { createServer } from "node:http";
import { Effect, Layer } from "effect";
import { Stripe } from "stripe";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import type { Id } from "@/convex/_generated/dataModel";
import { eventRevenue } from "@/convex/checkouts/revenue";
import { StripeClient, stripeClientTestLayer } from "@/convex/checkouts/stripe";
import type { IStripeClient } from "@/convex/checkouts/stripe";
import { processStripeWebhook } from "@/convex/checkouts/stripeWebhook";
import {
  insertEvent,
  insertOrganization,
  nextSubmissionKey,
  prepareVerified,
} from "@/convex/test/huiaFixtures.testHelper";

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

test("completion reports a missing Checkout and a missing Event separately so the webhook can request a retry", async () => {
  const { t, event } = await setupCheckout();

  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_missing" }),
  ).toEqual({ kind: "checkout-missing" });

  await t.run(async (ctx) => await ctx.db.delete("events", event._id));

  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId: "cs_test_reconcile",
    }),
  ).toEqual({ kind: "event-missing" });
});

test("overflow completion also stores the PaymentIntent", async () => {
  const { t, prepared, event } = await setupCheckout();
  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { capacity: 1 });
    await addRegistrationCounts(ctx, event._id, { registeredCount: 1 });
  });
  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId: "cs_test_reconcile",
      stripePaymentIntentId: "pi_overflow",
    }),
  ).toEqual({ kind: "refunded" });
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
        metadata: deployment ? { huiaDeployment: deployment } : {},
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

test("a signed owned payment with missing records answers 503 so Stripe retries", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  vi.stubEnv("CONVEX_CLOUD_URL", "https://this-deployment.convex.cloud");
  const t = convexTest(schema, modules);
  const logs = captureLogLines();

  const response = await t.fetch(
    "/webhooks/stripe",
    paidWebhookRequest("cs_missing_own_payment", "https://this-deployment.convex.cloud"),
  );

  expect(response.status).toBe(503);
  expect(logs()).toEqual([
    expect.objectContaining({ level: "error", stripeSessionId: "cs_missing_own_payment" }),
  ]);
});

test("a known legacy Checkout whose Event is missing answers 503 so Stripe retries", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  const { t, event, prepared } = await setupCheckout();
  await t.run(async (ctx) => await ctx.db.delete("events", event._id));

  const logs = captureLogLines();
  const response = await t.fetch("/webhooks/stripe", paidWebhookRequest("cs_test_reconcile"));

  expect(response.status).toBe(503);
  expect(logs()).toEqual([
    expect.objectContaining({
      level: "error",
      checkoutId: prepared.checkoutId,
      stripeSessionId: "cs_test_reconcile",
    }),
  ]);
});

test("a missing webhook secret or secret key answers an empty 500 instead of rejecting payments as forged", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  const t = convexTest(schema, modules);
  const unconfigured = await t.fetch("/webhooks/stripe", paidWebhookRequest("cs_unconfigured"));

  expect(unconfigured.status).toBe(500);
  expect(await unconfigured.text()).toBe("");

  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  const keyless = await t.fetch("/webhooks/stripe", paidWebhookRequest("cs_unconfigured"));

  expect(keyless.status).toBe(500);
  expect(await keyless.text()).toBe("");
});

test("a bad signature is refused and logged once, without anything the sender wrote", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_other");
  const logs = captureLogLines();
  const t = convexTest(schema, modules);
  const response = await t.fetch("/webhooks/stripe", paidWebhookRequest("cs_forged"));

  expect(response.status).toBe(400);
  expect(logs()).toEqual([
    {
      level: "warn",
      message: expect.stringContaining("STRIPE_WEBHOOK_SECRET"),
      reason: "InvalidSignature",
    },
  ]);
});

function signedRequest(payload: string): RequestInit {
  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_fixture",
  });

  return { method: "POST", headers: { "stripe-signature": signature }, body: payload };
}

test("a correctly signed delivery that is not JSON is acknowledged, since redelivery cannot help", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  const t = convexTest(schema, modules);
  const response = await t.fetch("/webhooks/stripe", signedRequest("not json"));

  expect(response.status).toBe(200);
  expect(await response.text()).toBe("");
});

test("a defect while applying a verified event propagates instead of becoming an outcome", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  const t = convexTest(schema, modules);

  const payload = JSON.stringify({
    id: "evt_malformed",
    object: "event",
    type: "checkout.session.completed",
    data: { object: { object: "checkout.session", payment_status: "unpaid" } },
  });

  await expect(t.fetch("/webhooks/stripe", signedRequest(payload))).rejects.toThrow(
    "stripeSessionId",
  );
});

function signedDisputeEvent(disputeId: string) {
  const payload = JSON.stringify({
    id: "evt_dispute",
    object: "event",
    type: "charge.dispute.created",
    data: { object: { id: disputeId, object: "dispute" } },
  });

  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_fixture",
  });

  return { payload, signature };
}

type StripeDispute = Effect.Success<ReturnType<IStripeClient["retrieveDispute"]>>;

/** Handles one dispute webhook delivery against a Stripe account where `retrieveDispute` answers. */
async function deliverDispute(
  t: TestConvexApp,
  disputeId: string,
  retrieveDispute: () => Promise<Omit<StripeDispute, "id">> | Omit<StripeDispute, "id">,
) {
  const stripe = Layer.effect(
    StripeClient,
    Effect.map(StripeClient, (emptyAccount) =>
      StripeClient.of({
        ...emptyAccount,
        verifyWebhookEvent: (payload, signature) =>
          Effect.promise(
            async () =>
              await new Stripe("sk_test_fixture").webhooks.constructEventAsync(
                payload,
                signature,
                "whsec_fixture",
              ),
          ),
        retrieveDispute: (id) => Effect.promise(async () => ({ id, ...(await retrieveDispute()) })),
      }),
    ),
  ).pipe(Layer.provide(stripeClientTestLayer));

  const { payload, signature } = signedDisputeEvent(disputeId);

  await t.action(
    async (ctx) =>
      await runConvexAction(
        processStripeWebhook(ctx, payload, signature).pipe(Effect.provide(stripe)),
        (error) => {
          throw error;
        },
      ),
  );
}

test("a dispute with no PaymentIntent on it or its charge is still recorded", async () => {
  const t = convexTest(schema, modules);

  await deliverDispute(t, "dp_chargeless", () => ({
    status: "needs_response",
    amountCents: 2_500,
    paymentIntentId: undefined,
  }));

  const disputes = await t.run(async (ctx) => await ctx.db.query("paymentDisputes").take(10));

  expect(
    disputes.map(({ stripeDisputeId, stripePaymentIntentId, checkoutId }) => ({
      stripeDisputeId,
      stripePaymentIntentId,
      checkoutId,
    })),
  ).toEqual([
    { stripeDisputeId: "dp_chargeless", stripePaymentIntentId: undefined, checkoutId: undefined },
  ]);
});

async function setupAppealedPayment() {
  vi.useRealTimers();
  const { t, event, prepared } = await setupCheckout();

  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_test_reconcile",
    stripePaymentIntentId: "pi_appealed",
  });

  const saved = async () =>
    await t.run(async (ctx) => {
      const dispute = await ctx.db.query("paymentDisputes").unique();
      const { paidCents } = await eventRevenue(ctx, event._id);

      return { status: dispute?.status, checkoutId: dispute?.checkoutId, paidCents };
    });

  return {
    t,
    saved,
    checkoutId: prepared.checkoutId,
    facts: { amountCents: 1_000, paymentIntentId: "pi_appealed" },
  };
}

test("a final loss is read again and saved when an older appeal is saved first", async () => {
  const { t, saved, checkoutId, facts } = await setupAppealedPayment();
  const savedAtEachRead: Awaited<ReturnType<typeof saved>>[] = [];

  await deliverDispute(t, "dp_appealed", async () => {
    if (savedAtEachRead.length === 0) {
      await deliverDispute(t, "dp_appealed", () => ({ ...facts, status: "appeal_under_review" }));
    }

    savedAtEachRead.push(await saved());

    return { ...facts, status: "lost" };
  });

  const appealed = { status: "appeal_under_review", checkoutId, paidCents: 2_500 };

  expect(await saved()).toEqual({ status: "lost", checkoutId, paidCents: 1_500 });
  expect(savedAtEachRead).toEqual([appealed, appealed]);
});

test("an older appeal doesn't replace a loss that was already stored and is delivered again", async () => {
  const { t, saved, checkoutId, facts } = await setupAppealedPayment();
  await deliverDispute(t, "dp_appealed", () => ({ ...facts, status: "lost" }));

  let reads = 0;

  await deliverDispute(t, "dp_appealed", async () => {
    reads += 1;

    if (reads > 1) return { ...facts, status: "lost" };

    await deliverDispute(t, "dp_appealed", () => ({ ...facts, status: "lost" }));

    return { ...facts, status: "appeal_under_review" };
  });

  expect(await saved()).toEqual({ status: "lost", checkoutId, paidCents: 1_500 });
});

type FakeStripeReply = { status: number; body: unknown };

async function withFakeStripe(reply: (url: URL) => FakeStripeReply, run: () => Promise<void>) {
  const server = createServer((request, response) => {
    const { status, body } = reply(new URL(request.url ?? "/", "http://127.0.0.1"));

    response.writeHead(status, {
      "content-type": "application/json",
      "stripe-should-retry": "false",
    });
    response.end(JSON.stringify(body));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());

  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("STRIPE_API_BASE_URL", `http://127.0.0.1:${port}`);
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");

  try {
    await run();
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

async function disputeStatus(t: TestConvexApp, disputeId: string): Promise<number> {
  const { payload, signature } = signedDisputeEvent(disputeId);

  const response = await t.fetch("/webhooks/stripe", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: payload,
  });

  return response.status;
}

test("Stripe lookup failures answer 503 when Stripe is down and 500 when Stripe rejects the lookup", async () => {
  await withFakeStripe(
    (url) =>
      url.pathname.includes("dp_down")
        ? { status: 503, body: { error: { type: "api_error", message: "Try again later" } } }
        : {
            status: 404,
            body: {
              error: {
                type: "invalid_request_error",
                code: "resource_missing",
                message: "No such dispute",
              },
            },
          },
    async () => {
      const t = convexTest(schema, modules);

      expect(await disputeStatus(t, "dp_down")).toBe(503);
      expect(await disputeStatus(t, "dp_missing")).toBe(500);
    },
  );
});

function paidCheckoutStripe(url: URL): FakeStripeReply {
  if (url.pathname.startsWith("/v1/disputes/")) {
    return {
      status: 200,
      body: {
        id: "dp_paid_checkout",
        object: "dispute",
        status: "needs_response",
        amount: 2_500,
        payment_intent: "pi_paid_checkout",
        charge: null,
      },
    };
  }

  return {
    status: 200,
    body: {
      object: "list",
      has_more: false,
      data: [
        {
          id: "cs_test_reconcile",
          object: "checkout.session",
          status: "complete",
          payment_status: "paid",
          payment_intent: "pi_paid_checkout",
          metadata: {},
        },
      ],
    },
  };
}

async function disputedTicket(t: TestConvexApp, checkoutId: Id<"checkoutSessions">) {
  return await t.run(async (ctx) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    const registrationId =
      checkout?.detail.kind === "completed" ? checkout.detail.registrationId : undefined;

    const ticket = registrationId
      ? await ctx.db
          .query("tickets")
          .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
          .unique()
      : null;

    return { disputes: await ctx.db.query("paymentDisputes").take(10), ticket };
  });
}

test("a dispute on a paid Checkout completes it before suspending the Ticket", async () => {
  await withFakeStripe(paidCheckoutStripe, async () => {
    const { t, prepared } = await setupCheckout();

    expect(await disputeStatus(t, "dp_paid_checkout")).toBe(200);

    const linked = await disputedTicket(t, prepared.checkoutId);

    expect(linked.disputes).toHaveLength(1);
    expect(linked.disputes[0]?.checkoutId).toBe(prepared.checkoutId);
    expect(linked.ticket?.restriction?.kind).toBe("suspended");
  });
});

test("a dispute on a paid Checkout that cannot be applied yet answers 503 before linking", async () => {
  await withFakeStripe(paidCheckoutStripe, async () => {
    const { t, event } = await setupCheckout();
    await t.run(async (ctx) => await ctx.db.delete("events", event._id));

    expect(await disputeStatus(t, "dp_paid_checkout")).toBe(503);
    expect(await t.run(async (ctx) => await ctx.db.query("paymentDisputes").take(10))).toEqual([]);
  });
});

test("a dispute on a completed Checkout found by PaymentIntent suspends its Ticket without listing Sessions", async () => {
  const sessionLookups: string[] = [];

  const stripe = (url: URL): FakeStripeReply => {
    if (url.pathname.startsWith("/v1/disputes/")) return paidCheckoutStripe(url);
    sessionLookups.push(url.pathname);

    return { status: 503, body: { error: { type: "api_error", message: "Try again later" } } };
  };

  await withFakeStripe(stripe, async () => {
    const { t, prepared } = await setupCheckout();

    await t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId: "cs_test_reconcile",
      stripePaymentIntentId: "pi_paid_checkout",
    });

    expect(await disputeStatus(t, "dp_paid_checkout")).toBe(200);

    const linked = await disputedTicket(t, prepared.checkoutId);

    expect(sessionLookups).toEqual([]);
    expect(linked.disputes[0]?.checkoutId).toBe(prepared.checkoutId);
    expect(linked.ticket?.restriction?.kind).toBe("suspended");
  });
});
