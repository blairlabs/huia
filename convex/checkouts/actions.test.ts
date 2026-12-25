/// <reference types="vite/client" />
import { createServer } from "node:http";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { Effect, Layer } from "effect";
import { Stripe } from "stripe";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { ActionCtx } from "@/convex/_generated/server";
import {
  checkoutCustomText,
  checkoutPaymentIntentData,
  runOverflowRefund as overflowRefund,
  runRefundStatusCheck as refundStatusCheck,
  runSupersededSessionExpiry,
} from "@/convex/checkouts/actions";
import type {
  ExpireSupersededSessionArgs,
  OverflowRefundArgs,
  RefundStatusArgs,
} from "@/convex/checkouts/actions";
import { StripeClient, StripeRequestError, stripeClientTestLayer } from "@/convex/checkouts/stripe";
import type { IStripeClient } from "@/convex/checkouts/stripe";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import { casesHandled } from "@/shared/defects";
import {
  POLICY_URL_MAX_CHARS,
  REFUND_POLICY_CUSTOM_TEXT_PREFIX,
  STRIPE_CUSTOM_TEXT_MAX_CHARS,
} from "@/shared/limits";
import {
  insertEvent,
  insertOrganization,
  insertVerificationCode,
  nextSubmissionKey,
  prepareVerified,
} from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const STRIPE_SESSION_ID = "cs_overflow_refund";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function checkoutSession(
  paymentIntent: string | null,
  status: "open" | "complete" | "expired" = "complete",
  paymentStatus: "paid" | "unpaid" = "unpaid",
): Stripe.Checkout.Session {
  const event = new Stripe("sk_test_fixture").webhooks.constructEventWithoutVerification(
    JSON.stringify({
      id: "evt_overflow",
      object: "event",
      type: "checkout.session.completed",
      data: {
        object: {
          id: STRIPE_SESSION_ID,
          object: "checkout.session",
          payment_intent: paymentIntent,
          status,
          payment_status: paymentStatus,
        },
      },
    }),
  );

  if (event.type !== "checkout.session.completed") throw new Error("Expected a Checkout session");

  return event.data.object;
}

type StripeDouble = Layer.Layer<StripeClient>;

function stripeDouble(overrides: Partial<IStripeClient> = {}): StripeDouble {
  return Layer.effect(
    StripeClient,
    Effect.map(StripeClient, (emptyAccount) =>
      StripeClient.of({
        ...emptyAccount,
        retrieveCheckoutSession: () => Effect.succeed(checkoutSession("pi_overflow")),
        createRefund: () => Effect.succeed({ id: "re_overflow", status: "succeeded" }),
        retrieveRefund: () => Effect.succeed({ id: "re_overflow", status: "succeeded" }),
        ...overrides,
      }),
    ),
  ).pipe(Layer.provide(stripeClientTestLayer));
}

function stripeFailure(
  reason: StripeRequestError["reason"],
  code?: string,
): Effect.Effect<never, StripeRequestError> {
  return Effect.fail(
    new StripeRequestError({
      operation: "createRefund",
      reason,
      resourceId: "pi_overflow",
      code,
      requestId: "req_fixture",
      message: "Stripe request failed in a test double.",
      cause: undefined,
    }),
  );
}

async function runOverflowRefund(ctx: ActionCtx, stripe: StripeDouble, args: OverflowRefundArgs) {
  await runConvexAction(overflowRefund(ctx, args).pipe(Effect.provide(stripe)), casesHandled);
}

async function runRefundStatusCheck(ctx: ActionCtx, stripe: StripeDouble, args: RefundStatusArgs) {
  await runConvexAction(refundStatusCheck(ctx, args).pipe(Effect.provide(stripe)), casesHandled);
}

async function setUpRefundedCheckout() {
  const t = convexTest(schema, modules);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
      capacity: 1,
    });
  });

  const checkoutId = await t.run(async (ctx) => {
    const now = Date.now();

    return await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      fieldValues: {},
      amountCents: 2_500,
      searchText: "",
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "pending" } },
      stripeSessionId: STRIPE_SESSION_ID,
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000),
      expiresAt: now,
      updatedAt: now,
    });
  });

  return { t, checkoutId };
}

async function readCheckout(t: TestConvexApp, checkoutId: Id<"checkoutSessions">) {
  return await t.run(async (ctx) => await ctx.db.get("checkoutSessions", checkoutId));
}

function refundOutcome(checkout: Doc<"checkoutSessions"> | null) {
  return checkout?.detail.kind === "refunded" ? checkout.detail.refund.kind : undefined;
}

async function pendingJobs(t: TestConvexApp, name: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending" && job.name.includes(name),
    ),
  );
}

async function pendingStatusChecks(t: TestConvexApp) {
  return await pendingJobs(t, "checkRefundStatus");
}

test("shows the organisation refund policy on the Stripe Checkout page", () => {
  expect(checkoutCustomText("https://example.com/refunds")).toEqual({
    submit: { message: "Refund policy: https://example.com/refunds" },
  });
});

test("leaves the Stripe Checkout page unchanged without a refund policy", () => {
  expect(checkoutCustomText(null)).toBeUndefined();
});

test("a refund policy saved at the limit still fits Stripe's custom text", () => {
  const prefix = "https://example.com/";
  const refundPolicyUrl = `${prefix}${"a".repeat(POLICY_URL_MAX_CHARS - prefix.length)}`;
  const expectedMessage = `${REFUND_POLICY_CUSTOM_TEXT_PREFIX}${refundPolicyUrl}`;

  expect(refundPolicyUrl).toHaveLength(POLICY_URL_MAX_CHARS);
  expect(checkoutCustomText(refundPolicyUrl)).toEqual({ submit: { message: expectedMessage } });
  expect(expectedMessage).toHaveLength(STRIPE_CUSTOM_TEXT_MAX_CHARS);
});

test("names the Event and attendee on the Stripe payment so an Admin can find it", () => {
  expect(
    checkoutPaymentIntentData(
      {
        checkoutId: "checkout_fixture",
        eventId: "event_fixture",
        eventName: "Winter Hui",
        attendeeName: "Aroha Ngata",
        attendeeEmail: "aroha@example.com",
      },
      "https://huia.example.convex.cloud",
    ),
  ).toEqual({
    description: "Winter Hui ticket for Aroha Ngata",
    receipt_email: "aroha@example.com",
    metadata: {
      checkoutId: "checkout_fixture",
      eventId: "event_fixture",
      attendeeName: "Aroha Ngata",
      attendeeEmail: "aroha@example.com",
      huiaDeployment: "https://huia.example.convex.cloud",
    },
  });
});

test("records a refund Stripe settles immediately", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(ctx, stripeDouble(), {
        checkoutId,
        stripeSessionId: STRIPE_SESSION_ID,
      }),
  );

  const checkout = await readCheckout(t, checkoutId);

  expect(refundOutcome(checkout)).toBe("succeeded");
  expect(await pendingStatusChecks(t)).toHaveLength(0);
});

test("waits for a pending refund, then records the later success", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({
          createRefund: () => Effect.succeed({ id: "re_pending", status: "pending" }),
        }),
        { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  const pending = await readCheckout(t, checkoutId);

  expect(refundOutcome(pending)).toBe("pending");

  const scheduled = await pendingStatusChecks(t);

  expect(scheduled).toHaveLength(1);
  expect(scheduled[0]?.scheduledTime).toBe(Date.now() + 60 * 60 * 1000);

  await t.action(
    async (ctx) =>
      await runRefundStatusCheck(
        ctx,
        stripeDouble({
          retrieveRefund: () => Effect.succeed({ id: "re_pending", status: "succeeded" }),
        }),
        { checkoutId, refundId: "re_pending", attempt: 1 },
      ),
  );

  const settled = await readCheckout(t, checkoutId);

  expect(refundOutcome(settled)).toBe("succeeded");
});

test("waits for a pending refund, then records the later failure", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({
          createRefund: () => Effect.succeed({ id: "re_pending", status: "requires_action" }),
        }),
        { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("pending");

  await t.action(
    async (ctx) =>
      await runRefundStatusCheck(
        ctx,
        stripeDouble({
          retrieveRefund: () => Effect.succeed({ id: "re_pending", status: "failed" }),
        }),
        { checkoutId, refundId: "re_pending", attempt: 1 },
      ),
  );

  const failed = await readCheckout(t, checkoutId);

  expect(refundOutcome(failed)).toBe("failed");
});

test("records a refund Stripe rejects outright", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({
          createRefund: () => Effect.succeed({ id: "re_failed", status: "failed" }),
        }),
        { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  const failed = await readCheckout(t, checkoutId);

  expect(refundOutcome(failed)).toBe("failed");
  expect(await pendingStatusChecks(t)).toHaveLength(0);
});

test("marks a refund failed without retrying when Stripe is not configured", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(internal.checkouts.actions.refundOverflowPayment, {
    checkoutId,
    stripeSessionId: STRIPE_SESSION_ID,
  });

  expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("failed");
  expect(await pendingJobs(t, "refundOverflowPayment")).toHaveLength(0);
});

test("keeps checking a refund already sent to Stripe while Stripe is not configured", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(internal.checkouts.actions.checkRefundStatus, {
    checkoutId,
    refundId: "re_pending",
    attempt: 1,
  });

  expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("pending");
  expect(await pendingStatusChecks(t)).toHaveLength(1);
});

test("records a refund Stripe already made and gives up on a refund Stripe rejects", async () => {
  const already = await setUpRefundedCheckout();

  await already.t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({
          createRefund: () => stripeFailure("InvalidRequest", "charge_already_refunded"),
        }),
        { checkoutId: already.checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  expect(refundOutcome(await readCheckout(already.t, already.checkoutId))).toBe("succeeded");

  const rejected = await setUpRefundedCheckout();

  await rejected.t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({ createRefund: () => stripeFailure("InvalidRequest") }),
        { checkoutId: rejected.checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  expect(refundOutcome(await readCheckout(rejected.t, rejected.checkoutId))).toBe("failed");
  expect(await pendingJobs(rejected.t, "refundOverflowPayment")).toHaveLength(0);
});

test("marks a refund failed when the Checkout session has no PaymentIntent", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();
  const logs = captureLogLines();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({ retrieveCheckoutSession: () => Effect.succeed(checkoutSession(null)) }),
        { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("failed");

  expect(logs()).toEqual([
    expect.objectContaining({
      level: "error",
      message: expect.stringContaining("without a PaymentIntent"),
      checkoutId,
      stripeSessionId: STRIPE_SESSION_ID,
    }),
  ]);
});

test("a defect while refunding propagates instead of being retried as a Stripe failure", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await expect(
    t.action(
      async (ctx) =>
        await runOverflowRefund(
          ctx,
          stripeDouble({ createRefund: () => Effect.die(new Error("refund defect")) }),
          { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
        ),
    ),
  ).rejects.toThrow("refund defect");
  expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("pending");
  expect(await pendingJobs(t, "refundOverflowPayment")).toHaveLength(0);
});

const scheduledRunArgs = z.object({ attempt: z.number().optional() });

async function latestScheduledRun(t: TestConvexApp, name: string) {
  const runs = (await pendingJobs(t, name)).map((job) => ({
    args: job.args[0],
    attempt: scheduledRunArgs.parse(job.args[0]).attempt ?? 0,
    scheduledTime: job.scheduledTime,
  }));

  return runs.toSorted((a, b) => b.attempt - a.attempt)[0] ?? null;
}

function transientStripeError(): Effect.Effect<never, StripeRequestError> {
  return stripeFailure("Unavailable");
}

function stillPending(refundId: string) {
  return () => Effect.succeed({ id: refundId, status: "pending" });
}

test("gives up on a refund still pending after the last status check", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();
  const start = Date.now();

  const stuck = stripeDouble({
    createRefund: stillPending("re_stuck"),
    retrieveRefund: stillPending("re_stuck"),
  });

  await t.action(
    async (ctx) =>
      await runOverflowRefund(ctx, stuck, { checkoutId, stripeSessionId: STRIPE_SESSION_ID }),
  );

  let checks = 0;
  let waitedMs = 0;
  let next = await latestScheduledRun(t, "checkRefundStatus");

  while (next && next.attempt > checks) {
    checks = next.attempt;
    waitedMs += next.scheduledTime - start;
    const statusCheck: RefundStatusArgs = { checkoutId, refundId: "re_stuck", attempt: checks };

    expect(next.args).toEqual(statusCheck);
    expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("pending");

    await t.action(async (ctx) => await runRefundStatusCheck(ctx, stuck, statusCheck));
    next = await latestScheduledRun(t, "checkRefundStatus");
  }

  const gaveUp = await readCheckout(t, checkoutId);

  expect(refundOutcome(gaveUp)).toBe("failed");
  expect(checks).toBeGreaterThan(3);
  expect(waitedMs).toBeGreaterThanOrEqual(9 * 24 * 60 * 60 * 1000);
  expect(waitedMs).toBeLessThanOrEqual(11 * 24 * 60 * 60 * 1000);
});

test("keeps checking a pending refund through a transient Stripe error", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();
  const logs = captureLogLines();

  await t.action(
    async (ctx) =>
      await runRefundStatusCheck(ctx, stripeDouble({ retrieveRefund: transientStripeError }), {
        checkoutId,
        refundId: "re_pending",
        attempt: 1,
      }),
  );

  const checkout = await readCheckout(t, checkoutId);
  const next = await latestScheduledRun(t, "checkRefundStatus");

  expect(refundOutcome(checkout)).toBe("pending");
  expect(next?.args).toEqual({ checkoutId, refundId: "re_pending", attempt: 2 });
  expect(logs()).toEqual([
    {
      level: "warn",
      message: "Could not check an overflow refund status",
      checkoutId,
      stripeRefundId: "re_pending",
      operation: "createRefund",
      reason: "Unavailable",
      resourceId: "pi_overflow",
      stripeRequestId: "req_fixture",
    },
  ]);
});

test("retries a refund through transient Stripe errors, then records the failure", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();
  const failing = stripeDouble({ createRefund: transientStripeError });
  let args: OverflowRefundArgs = { checkoutId, stripeSessionId: STRIPE_SESSION_ID };
  let attempts = 0;

  for (;;) {
    attempts += 1;
    const run = args;

    await t.action(async (ctx) => await runOverflowRefund(ctx, failing, run));

    const next = await latestScheduledRun(t, "refundOverflowPayment");

    if (!next || next.attempt <= (run.attempt ?? 0)) break;

    expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("pending");
    args = { checkoutId, stripeSessionId: STRIPE_SESSION_ID, attempt: next.attempt };
    expect(next.args).toEqual(args);
  }

  const gaveUp = await readCheckout(t, checkoutId);

  expect(attempts).toBeGreaterThan(1);
  expect(refundOutcome(gaveUp)).toBe("failed");
});

test("a transient error on the first try still refunds on the retry", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(ctx, stripeDouble({ createRefund: transientStripeError }), {
        checkoutId,
        stripeSessionId: STRIPE_SESSION_ID,
      }),
  );

  const retryArgs: OverflowRefundArgs = {
    checkoutId,
    stripeSessionId: STRIPE_SESSION_ID,
    attempt: 1,
  };

  expect((await latestScheduledRun(t, "refundOverflowPayment"))?.args).toEqual(retryArgs);

  await t.action(async (ctx) => await runOverflowRefund(ctx, stripeDouble(), retryArgs));

  const refunded = await readCheckout(t, checkoutId);

  expect(refundOutcome(refunded)).toBe("succeeded");
});

const expiryArgs: ExpireSupersededSessionArgs = {
  stripeSessionId: STRIPE_SESSION_ID,
  stripeExpiresAt: Math.floor(new Date("2026-10-29T09:00:00.000Z").getTime() / 1_000),
};

async function expireSession(t: TestConvexApp, stripe: StripeDouble, args = expiryArgs) {
  await t.action(
    async (ctx) =>
      await runConvexAction(
        runSupersededSessionExpiry(ctx, args).pipe(Effect.provide(stripe)),
        casesHandled,
      ),
  );
}

test("does not retry expiring a superseded session when Stripe is not configured", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");
  const t = convexTest(schema, modules);

  await t.action(internal.checkouts.actions.expireSupersededSession, expiryArgs);

  expect(await pendingJobs(t, "expireSupersededSession")).toHaveLength(0);
});

test("logs what to do when it gives up expiring a superseded session", async () => {
  const t = convexTest(schema, modules);
  const logs = captureLogLines();

  await expireSession(
    t,
    stripeDouble({ retrieveCheckoutSession: () => stripeFailure("Unavailable") }),
    { ...expiryArgs, attempt: 4 },
  );

  expect(await pendingJobs(t, "expireSupersededSession")).toHaveLength(0);
  expect(logs()).toEqual([
    expect.objectContaining({
      level: "error",
      message: expect.stringContaining("Expire it in the Stripe dashboard"),
      stripeSessionId: STRIPE_SESSION_ID,
      attempts: 5,
    }),
  ]);
});

test("retries a superseded session that Stripe could not expire, and gives up on one Stripe rejects", async () => {
  const unavailable = convexTest(schema, modules);

  await expireSession(
    unavailable,
    stripeDouble({
      retrieveCheckoutSession: () => Effect.succeed(checkoutSession(null, "open")),
      expireCheckoutSession: () => stripeFailure("Unavailable"),
    }),
  );

  expect((await latestScheduledRun(unavailable, "expireSupersededSession"))?.args).toEqual({
    ...expiryArgs,
    attempt: 1,
  });

  const rejected = convexTest(schema, modules);
  const logs = captureLogLines();

  await expireSession(
    rejected,
    stripeDouble({ retrieveCheckoutSession: () => stripeFailure("InvalidRequest") }),
  );

  expect(await pendingJobs(rejected, "expireSupersededSession")).toHaveLength(0);
  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("Not retrying superseded Stripe session expiry"),
      stripeSessionId: STRIPE_SESSION_ID,
      operation: "createRefund",
      reason: "InvalidRequest",
      resourceId: "pi_overflow",
      stripeRequestId: "req_fixture",
    },
  ]);
});

test("a superseded session paid before Stripe could expire it completes the Checkout without a retry", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, { orgId: organization._id, ticketPriceCents: 2_500 });
  });

  const prepared = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
    submissionKey: nextSubmissionKey(),
  });

  if (prepared.kind !== "paid") throw new Error("Expected a paid Checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: STRIPE_SESSION_ID,
  });

  const reads: string[] = [];

  await expireSession(
    t,
    stripeDouble({
      retrieveCheckoutSession: () => {
        reads.push(reads.length === 0 ? "open" : "paid");

        return Effect.succeed(
          reads.length === 1
            ? checkoutSession(null, "open")
            : checkoutSession("pi_paid", "complete", "paid"),
        );
      },
      expireCheckoutSession: () => stripeFailure("InvalidRequest"),
    }),
  );

  expect(reads).toEqual(["open", "paid"]);
  expect((await readCheckout(t, prepared.checkoutId))?.status).toBe("completed");
  expect(await pendingJobs(t, "expireSupersededSession")).toHaveLength(0);
});

test("a defect while expiring a superseded session propagates instead of being retried", async () => {
  const t = convexTest(schema, modules);

  await expect(
    expireSession(
      t,
      stripeDouble({
        retrieveCheckoutSession: () => Effect.succeed(checkoutSession(null, "open")),
        expireCheckoutSession: () => Effect.die(new Error("expiry defect")),
      }),
    ),
  ).rejects.toThrow("expiry defect");
  expect(await pendingJobs(t, "expireSupersededSession")).toHaveLength(0);
});

test("payment reconciliation reports missing Stripe configuration and Stripe outages as messages", async () => {
  vi.useRealTimers();

  const server = createServer((_request, response) => {
    response.writeHead(503, {
      "content-type": "application/json",
      "stripe-should-retry": "false",
    });
    response.end(JSON.stringify({ error: { type: "api_error", message: "Try again later" } }));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());

  try {
    const args = { stripeSessionId: STRIPE_SESSION_ID };
    const unconfigured = (await setUpRefundedCheckout()).t;
    registerRateLimiter(unconfigured);

    vi.stubEnv("STRIPE_SECRET_KEY", "");
    await expect(
      unconfigured.action(api.checkouts.actions.reconcilePayment, args),
    ).rejects.toMatchObject({
      name: "ConvexError",
      data: "Stripe is not configured. Contact the organisation.",
    });

    const unavailable = (await setUpRefundedCheckout()).t;
    registerRateLimiter(unavailable);

    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    vi.stubEnv("STRIPE_API_BASE_URL", `http://127.0.0.1:${port}`);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");

    const logs = captureLogLines();

    await expect(
      unavailable.action(api.checkouts.actions.reconcilePayment, args),
    ).rejects.toMatchObject({
      name: "ConvexError",
      data: "Stripe is unavailable right now. Check the payment status again shortly.",
    });
    expect(logs()).toEqual([
      expect.objectContaining({
        level: "error",
        message: expect.stringContaining("Could not reconcile a Stripe payment"),
        stripeSessionId: STRIPE_SESSION_ID,
        reason: "Unavailable",
      }),
    ]);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

type FakeStripeReply = { status: number; body: string };

async function withFakeStripe(
  reply: (request: {
    method: string;
    path: string;
    idempotencyKey: string | undefined;
  }) => FakeStripeReply,
  run: () => Promise<void>,
) {
  const server = createServer((request, response) => {
    const idempotencyKey = request.headers["idempotency-key"];

    const { status, body } = reply({
      method: request.method ?? "GET",
      path: new URL(request.url ?? "/", "http://127.0.0.1").pathname,
      idempotencyKey: Array.isArray(idempotencyKey) ? idempotencyKey[0] : idempotencyKey,
    });

    request.resume();
    request.on("end", () => {
      response.writeHead(status, {
        "content-type": "application/json",
        "stripe-should-retry": "false",
      });
      response.end(body);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());

  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("STRIPE_API_BASE_URL", `http://127.0.0.1:${port}`);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");

  try {
    await run();
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

async function paidCheckoutSubmission(status: Doc<"events">["status"] = "open") {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, { orgId: organization._id, ticketPriceCents: 2_500, status });
  });

  const verification = await insertVerificationCode(t, {
    eventSlug: event.slug,
    email: "ana@example.com",
  });

  const submission = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
    submissionKey: nextSubmissionKey(),
    ...verification,
  };

  return { t, submission };
}

async function startPaidCheckout() {
  const { t, submission } = await paidCheckoutSubmission();

  return { t, checkout: t.action(api.checkouts.actions.createCheckout, submission) };
}

async function attachedSessions(t: TestConvexApp) {
  return await t.run(async (ctx) =>
    (await ctx.db.query("checkoutSessions").take(10)).map(
      (checkout) => checkout.stripeSessionId ?? null,
    ),
  );
}

test("a paid Checkout opens a Stripe session keyed by the Checkout and attaches it", async () => {
  vi.useRealTimers();
  const keys: (string | undefined)[] = [];

  await withFakeStripe(
    ({ method, path, idempotencyKey }) => {
      if (method === "POST" && path === "/v1/checkout/sessions") keys.push(idempotencyKey);

      return {
        status: 200,
        body: JSON.stringify({
          id: "cs_created",
          object: "checkout.session",
          status: "open",
          url: "https://checkout.stripe.test/cs_created",
        }),
      };
    },
    async () => {
      const { t, checkout } = await startPaidCheckout();

      await expect(checkout).resolves.toEqual({
        kind: "redirect",
        url: "https://checkout.stripe.test/cs_created",
      });

      const checkoutIds = await t.run(async (ctx) =>
        (await ctx.db.query("checkoutSessions").take(10)).map((row) => row._id),
      );

      expect(keys).toEqual(checkoutIds);
      expect(await attachedSessions(t)).toEqual(["cs_created"]);
    },
  );
});

test("after a Stripe outage the Participant retries with the same code and gets the same Checkout", async () => {
  vi.useRealTimers();
  let stripeUp = false;
  const keys: (string | undefined)[] = [];

  await withFakeStripe(
    ({ method, path, idempotencyKey }) => {
      if (method === "POST" && path === "/v1/checkout/sessions") keys.push(idempotencyKey);

      return stripeUp
        ? {
            status: 200,
            body: JSON.stringify({
              id: "cs_after_outage",
              object: "checkout.session",
              status: "open",
              url: "https://checkout.stripe.test/cs_after_outage",
            }),
          }
        : {
            status: 503,
            body: JSON.stringify({ error: { type: "api_error", message: "Try again later" } }),
          };
    },
    async () => {
      const { t, submission } = await paidCheckoutSubmission();

      await expect(
        t.action(api.checkouts.actions.createCheckout, submission),
      ).rejects.toMatchObject({
        name: "ConvexError",
        data: "Stripe could not open this checkout. Try again, or contact the organisation if the problem continues.",
      });
      expect(await attachedSessions(t)).toEqual([null]);

      stripeUp = true;

      await expect(t.action(api.checkouts.actions.createCheckout, submission)).resolves.toEqual({
        kind: "redirect",
        url: "https://checkout.stripe.test/cs_after_outage",
      });
      expect(await attachedSessions(t)).toEqual(["cs_after_outage"]);
      expect(new Set(keys).size).toBe(1);
    },
  );
});

test.each([
  {
    failure: "refuses the request",
    line: { message: expect.stringContaining("Could not start"), reason: "InvalidRequest" },
    message:
      "Stripe could not open this checkout. Try again, or contact the organisation if the problem continues.",
    reply: {
      status: 400,
      body: JSON.stringify({
        error: { type: "invalid_request_error", message: "Invalid currency" },
      }),
    },
  },
  {
    failure: "opens a session without a URL",
    line: {
      message: expect.stringContaining("without a link"),
      stripeSessionId: "cs_without_url",
    },
    message: "Stripe did not return a checkout link. Contact the organisation for help.",
    reply: {
      status: 200,
      body: JSON.stringify({
        id: "cs_without_url",
        object: "checkout.session",
        status: "open",
        url: null,
      }),
    },
  },
])(
  "when Stripe $failure, the Participant is told how to get help and what a retry requires",
  async ({ reply, message, line }) => {
    vi.useRealTimers();
    const logs = captureLogLines();

    await withFakeStripe(
      () => reply,
      async () => {
        const { checkout } = await startPaidCheckout();

        await expect(checkout).rejects.toMatchObject({
          name: "ConvexError",
          data: message,
        });
        expect(logs()).toEqual([
          expect.objectContaining({ level: "error", checkoutId: expect.any(String), ...line }),
        ]);
      },
    );
  },
);

test("a Participant whose Stripe session has closed is told so without a log line", async () => {
  vi.useRealTimers();

  await withFakeStripe(
    () => ({
      status: 200,
      body: JSON.stringify({
        id: "cs_closed",
        object: "checkout.session",
        status: "expired",
        url: null,
      }),
    }),
    async () => {
      const { t, submission } = await paidCheckoutSubmission();

      const prepared = await t.mutation(internal.checkouts.lifecycle.prepare, {
        ...submission,
        allowlistRevision: null,
      });

      if (prepared.kind !== "paid") throw new Error("Expected a paid checkout");

      await t.mutation(internal.checkouts.lifecycle.attachSession, {
        checkoutId: prepared.checkoutId,
        stripeSessionId: "cs_closed",
      });

      const logs = captureLogLines();

      await expect(t.action(api.checkouts.actions.createCheckout, submission)).rejects.toThrow(
        "This checkout is no longer available",
      );
      expect(logs()).toEqual([]);
    },
  );
});

test("a blank Stripe secret key is reported as missing configuration when opening a Checkout", async () => {
  vi.useRealTimers();
  vi.stubEnv("STRIPE_SECRET_KEY", " ");
  const { checkout } = await startPaidCheckout();

  await expect(checkout).rejects.toMatchObject({
    name: "ConvexError",
    data: "Stripe is not configured. Contact the organisation.",
  });
});

test("an invalid local Stripe emulator URL is a defect, not a checkout message", async () => {
  vi.useRealTimers();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("STRIPE_API_BASE_URL", "not a url");
  const { checkout } = await startPaidCheckout();

  await expect(checkout).rejects.toThrow("STRIPE_API_BASE_URL");
  await expect(checkout).rejects.not.toMatchObject({ name: "ConvexError" });
});

test("a refused Checkout comes back from prepare as a reason and createCheckout writes its copy", async () => {
  vi.useRealTimers();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  const { t, submission } = await paidCheckoutSubmission("closed");
  const refusal = "Registration is closed for this event. Contact the organisation for help.";

  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, { ...submission, allowlistRevision: null }),
  ).resolves.toEqual({ kind: "checkout-refused", reason: "RegistrationClosed" });
  await expect(t.action(api.checkouts.actions.createCheckout, submission)).rejects.toMatchObject({
    name: "ConvexError",
    data: refusal,
  });
  expect(await attachedSessions(t)).toEqual([]);
});
