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
  reconcileStripeSession,
  runCheckoutCancellation,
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
  eventWithCounts,
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  insertVerificationCode,
  joinWaitlistVerified,
  nextSubmissionKey,
  prepareVerified,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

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
        paymentIntentStatus: () => Effect.succeed("processing"),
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

test.each([
  { initial: "pending", final: "succeeded" },
  { initial: "requires_action", final: "failed" },
] as const)(
  "waits for a $initial refund, then records that it $final",
  async ({ initial, final }) => {
    const { t, checkoutId } = await setUpRefundedCheckout();

    await t.action(
      async (ctx) =>
        await runOverflowRefund(
          ctx,
          stripeDouble({
            createRefund: () => Effect.succeed({ id: "re_pending", status: initial }),
          }),
          { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
        ),
    );

    expect(refundOutcome(await readCheckout(t, checkoutId))).toBe("pending");

    const scheduled = await pendingStatusChecks(t);

    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]?.scheduledTime).toBe(Date.now() + 60 * 60 * 1000);

    await t.action(
      async (ctx) =>
        await runRefundStatusCheck(
          ctx,
          stripeDouble({
            retrieveRefund: () => Effect.succeed({ id: "re_pending", status: final }),
          }),
          { checkoutId, refundId: "re_pending", attempt: 1 },
        ),
    );

    expect(refundOutcome(await readCheckout(t, checkoutId))).toBe(final);
  },
);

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
    form: URLSearchParams;
  }) => FakeStripeReply | Promise<FakeStripeReply>,
  run: () => Promise<void>,
) {
  const server = createServer((request, response) => {
    const idempotencyKey = request.headers["idempotency-key"];
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));

    async function answer() {
      const { status, body } = await reply({
        method: request.method ?? "GET",
        path: new URL(request.url ?? "/", "http://127.0.0.1").pathname,
        idempotencyKey: Array.isArray(idempotencyKey) ? idempotencyKey[0] : idempotencyKey,
        form: new URLSearchParams(Buffer.concat(chunks).toString()),
      });

      response.writeHead(status, {
        "content-type": "application/json",
        "stripe-should-retry": "false",
      });
      response.end(body);
    }

    request.on("end", () => void answer());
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

async function paidCheckoutSubmission(status: Doc<"events">["status"] = "open", capacity = 0) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
      status,
      capacity,
    });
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

  return { t, event, submission };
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
  const cancelUrls: (string | null)[] = [];

  await withFakeStripe(
    ({ method, path, idempotencyKey, form }) => {
      if (method === "POST" && path === "/v1/checkout/sessions") {
        keys.push(idempotencyKey);
        cancelUrls.push(form.get("cancel_url"));
      }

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
      expect(cancelUrls).toEqual([
        expect.stringMatching(
          new RegExp(`/events/[^/]+/register\\?checkout=${checkoutIds[0]}$`, "u"),
        ),
      ]);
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

test.each([
  { closed: "expired", session: { status: "expired", payment_intent: null } },
  {
    closed: "lost its delayed payment",
    session: { status: "complete", payment_status: "unpaid", payment_intent: "pi_failed" },
  },
])(
  "a Participant whose Stripe session $closed is told so without a log line, and the seat is freed",
  async ({ session }) => {
    vi.useRealTimers();

    await withFakeStripe(
      ({ path }) => ({
        status: 200,
        body: JSON.stringify(
          path.startsWith("/v1/payment_intents/")
            ? { id: "pi_failed", object: "payment_intent", status: "canceled" }
            : { id: "cs_closed", object: "checkout.session", url: null, ...session },
        ),
      }),
      async () => {
        const { t, event, submission } = await paidCheckoutSubmission("open", 1);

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
        expect(await seatOutcome(t, event._id)).toEqual(RELEASED);
      },
    );
  },
);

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

async function openCheckout({
  capacity = 1,
  discountCode,
  allowMultipleRegistrationsPerEmail = false,
}: {
  capacity?: number;
  discountCode?: string;
  allowMultipleRegistrationsPerEmail?: boolean;
} = {}) {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
      capacity,
      allowMultipleRegistrationsPerEmail,
    });
  });

  const submission = {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
    submissionKey: nextSubmissionKey(),
  };

  if (discountCode) {
    await t.run(
      async (ctx) => await insertDiscountCode(ctx, { event, code: discountCode, maxUses: 1 }),
    );
  }

  const prepared = await prepareVerified(t, { ...submission, discountCode });

  if (prepared.kind !== "paid") throw new Error("Expected a paid Checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: STRIPE_SESSION_ID,
  });

  const { checkoutId } = prepared;

  return {
    t,
    event,
    submission,
    checkoutId,
    returned: { submissionKey: submission.submissionKey, checkoutId },
  };
}

async function cancelCheckout(
  t: TestConvexApp,
  stripe: StripeDouble,
  returned: { submissionKey: string; checkoutId: string },
) {
  return await t.action(
    async (ctx) =>
      await runConvexAction(
        runCheckoutCancellation(ctx, returned).pipe(Effect.provide(stripe)),
        casesHandled,
      ),
  );
}

type SessionWebhook =
  | "checkout.session.completed"
  | "checkout.session.expired"
  | "checkout.session.async_payment_succeeded"
  | "checkout.session.async_payment_failed";

async function deliverWebhook(
  t: TestConvexApp,
  type: SessionWebhook,
  session: Stripe.Checkout.Session,
) {
  const payload = JSON.stringify({
    id: `evt_${type}`,
    object: "event",
    type,
    data: { object: session },
  });

  const signature = new Stripe("sk_test_fixture").webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_fixture",
  });

  const response = await t.fetch("/webhooks/stripe", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: payload,
  });

  expect(response.status).toBe(200);
}

async function seatOutcome(t: TestConvexApp, eventId: Id<"events">) {
  return await t.run(async (ctx) => {
    const event = await eventWithCounts(ctx, eventId);
    const tickets = await ctx.db.query("tickets").take(10);
    const checkouts = await ctx.db.query("checkoutSessions").take(10);

    return {
      held: event?.heldCount,
      registered: event?.registeredCount,
      tickets: tickets.length,
      checkouts: checkouts.map((checkout) => checkout.status),
    };
  });
}

type SeatOutcome = Awaited<ReturnType<typeof seatOutcome>>;

const HELD: SeatOutcome = { held: 1, registered: 0, tickets: 0, checkouts: ["pending"] };
const RELEASED: SeatOutcome = { held: 0, registered: 0, tickets: 0, checkouts: ["expired"] };
const TICKETED: SeatOutcome = { held: 0, registered: 1, tickets: 1, checkouts: ["completed"] };

const paidSession = () => checkoutSession("pi_paid", "complete", "paid");
const settlingSession = () => checkoutSession("pi_settling", "complete", "unpaid");
const expiredSession = () => checkoutSession(null, "expired");

test("cancelling expires the Stripe session before it frees the seat, and tells the Waitlist", async () => {
  const { t, event, returned } = await openCheckout();

  await joinWaitlistVerified(t, {
    eventSlug: event.slug,
    name: "Wiremu Pere",
    email: "wiremu@example.com",
  });

  const heldWhenExpired: unknown[] = [];

  const outcome = await t.action(
    async (ctx) =>
      await runConvexAction(
        runCheckoutCancellation(ctx, returned).pipe(
          Effect.provide(
            stripeDouble({
              retrieveCheckoutSession: () => Effect.succeed(checkoutSession(null, "open")),
              expireCheckoutSession: () =>
                Effect.promise(async () => {
                  const view = await ctx.runQuery(api.events.queries.getPublic, {
                    eventSlug: event.slug,
                  });

                  heldWhenExpired.push(view?.event.isFull);

                  return expiredSession();
                }),
            }),
          ),
        ),
        casesHandled,
      ),
  );

  expect(outcome).toEqual({ kind: "released" });
  expect(heldWhenExpired).toEqual([true]);
  expect(await seatOutcome(t, event._id)).toEqual(RELEASED);
  expect(await pendingJobs(t, "waitlist")).not.toHaveLength(0);
});

test("after cancelling, the same email can start a new Checkout from another tab at once", async () => {
  const { t, event, submission, returned } = await openCheckout({ capacity: 2 });
  const elsewhere = { ...submission, submissionKey: nextSubmissionKey() };

  await cancelCheckout(
    t,
    stripeDouble({ retrieveCheckoutSession: () => Effect.succeed(expiredSession()) }),
    returned,
  );

  await expect(prepareVerified(t, elsewhere)).resolves.toMatchObject({ kind: "paid" });
  await expect(prepareVerified(t, submission)).rejects.toThrow("CheckoutInProgress");
  expect(await seatOutcome(t, event._id)).toMatchObject({ held: 1, tickets: 0 });
});

test.each([
  {
    race: "the payment lands before the page is closed",
    reads: [paidSession],
    webhooks: [["checkout.session.completed", paidSession]],
    ends: TICKETED,
  },
  {
    race: "the payment lands between reading the session and expiring it",
    reads: [() => checkoutSession(null, "open"), paidSession],
    webhooks: [["checkout.session.completed", paidSession]],
    ends: TICKETED,
  },
  {
    race: "a delayed payment succeeds later",
    reads: [settlingSession],
    webhooks: [
      ["checkout.session.completed", settlingSession],
      ["checkout.session.async_payment_succeeded", paidSession],
    ],
    ends: TICKETED,
  },
  {
    race: "a delayed payment fails later",
    reads: [settlingSession],
    webhooks: [
      ["checkout.session.completed", settlingSession],
      ["checkout.session.async_payment_failed", settlingSession],
    ],
    ends: RELEASED,
  },
] satisfies {
  race: string;
  reads: (() => Stripe.Checkout.Session)[];
  webhooks: [SessionWebhook, () => Stripe.Checkout.Session][];
  ends: SeatOutcome;
}[])(
  "cancelling after paying keeps the seat and shows the payment when $race",
  async ({ reads, webhooks, ends }) => {
    const { t, event, returned } = await openCheckout();
    const remaining = [...reads];

    const outcome = await cancelCheckout(
      t,
      stripeDouble({
        retrieveCheckoutSession: () =>
          Effect.sync(() => (remaining.shift() ?? itemAt(reads, reads.length - 1))()),
        expireCheckoutSession: () => stripeFailure("InvalidRequest"),
      }),
      returned,
    );

    expect(outcome).toEqual({ kind: "payment-submitted", stripeSessionId: STRIPE_SESSION_ID });
    expect(await seatOutcome(t, event._id)).toEqual(
      itemAt(reads, reads.length - 1) === paidSession ? TICKETED : HELD,
    );

    for (const [type, session] of webhooks) await deliverWebhook(t, type, session());

    expect(await seatOutcome(t, event._id)).toEqual(ends);
  },
);

test.each([
  {
    webhook: "checkout.session.completed" as const,
    session: paidSession,
    outcome: { kind: "payment-submitted", stripeSessionId: STRIPE_SESSION_ID },
    ends: TICKETED,
  },
  {
    webhook: "checkout.session.expired" as const,
    session: expiredSession,
    outcome: { kind: "nothing-to-cancel" },
    ends: RELEASED,
  },
])(
  "cancelling after $webhook changes nothing and does not call Stripe",
  async ({ webhook, session, outcome, ends }) => {
    const { t, event, returned } = await openCheckout();

    await deliverWebhook(t, webhook, session());

    expect(
      await cancelCheckout(
        t,
        stripeDouble({ retrieveCheckoutSession: () => Effect.die("Stripe was called") }),
        returned,
      ),
    ).toEqual(outcome);
    expect(await seatOutcome(t, event._id)).toEqual(ends);
  },
);

test("the expiry webhook that follows a cancelled Checkout does not free a second seat", async () => {
  const { t, event, submission, returned } = await openCheckout();

  await cancelCheckout(
    t,
    stripeDouble({ retrieveCheckoutSession: () => Effect.succeed(expiredSession()) }),
    returned,
  );

  await prepareVerified(t, {
    ...submission,
    attendeeEmail: "wiremu@example.com",
    submissionKey: nextSubmissionKey(),
  });
  await deliverWebhook(t, "checkout.session.expired", expiredSession());

  expect(await seatOutcome(t, event._id)).toMatchObject({
    held: 1,
    checkouts: ["expired", "pending"],
  });
});

test("the seat stays held until its usual expiry when Stripe cannot close the session", async () => {
  const outages: Partial<IStripeClient>[] = [
    { retrieveCheckoutSession: transientStripeError },
    {
      retrieveCheckoutSession: () => Effect.succeed(checkoutSession(null, "open")),
      expireCheckoutSession: transientStripeError,
    },
  ];

  for (const outage of outages) {
    const { t, event, returned } = await openCheckout();

    expect(await cancelCheckout(t, stripeDouble(outage), returned)).toEqual({
      kind: "still-held",
    });
    expect(await seatOutcome(t, event._id)).toEqual(HELD);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await seatOutcome(t, event._id)).toEqual(RELEASED);
  }
});

test("only the submission key that opened a Checkout can cancel it, and only that Checkout", async () => {
  const { t, event, returned } = await openCheckout();

  for (const guess of [
    { ...returned, submissionKey: nextSubmissionKey() },
    { ...returned, submissionKey: returned.checkoutId },
    { ...returned, submissionKey: "" },
    { ...returned, checkoutId: "cancelled" },
    { ...returned, checkoutId: event._id },
  ]) {
    expect(await t.action(api.checkouts.actions.cancelCheckout, guess)).toEqual({
      kind: "nothing-to-cancel",
    });
  }

  expect(await seatOutcome(t, event._id)).toEqual(HELD);
});

test("the cancel link of a replaced Checkout leaves the newer one open", async () => {
  const { t, event, correctedForm, returned, stripe } = await openCheckoutElsewhere();

  await withFakeStripe(stripe.reply, async () => {
    await t.action(api.checkouts.actions.createCheckout, await correctedForm());

    expect(await t.action(api.checkouts.actions.cancelCheckout, returned)).toEqual({
      kind: "nothing-to-cancel",
    });
  });

  expect(stripe.openSessions()).toEqual(["cs_replacement_1"]);
  expect(await seatOutcome(t, event._id)).toMatchObject({
    held: 1,
    checkouts: ["expired", "pending"],
  });
});

async function reconcile(t: TestConvexApp, stripe: StripeDouble) {
  return await t.action(
    async (ctx) =>
      await runConvexAction(
        reconcileStripeSession(ctx, STRIPE_SESSION_ID).pipe(Effect.provide(stripe), Effect.orDie),
        casesHandled,
      ),
  );
}

test.each(["cancelling", "the success page"])(
  "a delayed payment seen by %s keeps its seat past the old deadline when its webhook is late",
  async (seenBy) => {
    const { t, event, returned } = await openCheckout();

    const stripe = stripeDouble({
      retrieveCheckoutSession: () => Effect.succeed(settlingSession()),
    });

    if (seenBy === "cancelling") await cancelCheckout(t, stripe, returned);
    else await reconcile(t, stripe);

    vi.advanceTimersByTime(36 * 60 * 1_000);
    await t.finishInProgressScheduledFunctions();
    await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});
    expect(await seatOutcome(t, event._id)).toEqual(HELD);

    await deliverWebhook(t, "checkout.session.async_payment_succeeded", paidSession());
    expect(await seatOutcome(t, event._id)).toEqual(TICKETED);
  },
);

test.each([
  { seenBy: "cancelling", settle: cancelCheckout, outcome: { kind: "released" } },
  { seenBy: "the success page", settle: reconcile, outcome: "failed" },
])(
  "a delayed payment that $seenBy finds failed frees the seat without waiting for the webhook",
  async ({ settle, outcome }) => {
    const { t, event, returned } = await openCheckout();

    const stripe = stripeDouble({
      retrieveCheckoutSession: () => Effect.succeed(settlingSession()),
      paymentIntentStatus: () => Effect.succeed("requires_payment_method"),
    });

    await t.mutation(internal.checkouts.lifecycle.markProcessing, {
      stripeSessionId: STRIPE_SESSION_ID,
    });

    expect(await settle(t, stripe, returned)).toEqual(outcome);
    expect(await seatOutcome(t, event._id)).toEqual(RELEASED);
  },
);

test("repeated cancels of one Checkout are throttled before they reach Stripe", async () => {
  const { t, returned } = await openCheckout();
  let reads = 0;

  const stripe = stripeDouble({
    retrieveCheckoutSession: () => {
      reads += 1;

      return stripeFailure("Unavailable");
    },
  });

  await cancelCheckout(t, stripe, returned);
  await cancelCheckout(t, stripe, returned);

  expect(reads).toBe(1);
});

type FakeSession = {
  id: string;
  object: "checkout.session";
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid";
  payment_intent: string | null;
  url: string | null;
};

const PAID = { status: "complete", payment_status: "paid", payment_intent: "pi_paid" } as const;

const SETTLING = {
  status: "complete",
  payment_status: "unpaid",
  payment_intent: "pi_settling",
} as const;

function fakeStripeAccount() {
  const sessions = new Map<string, FakeSession>();

  function open(id: string): FakeSession {
    const session: FakeSession = {
      id,
      object: "checkout.session",
      status: "open",
      payment_status: "unpaid",
      payment_intent: null,
      url: `https://checkout.stripe.test/${id}`,
    };

    sessions.set(id, session);

    return session;
  }

  const account = {
    first: open(STRIPE_SESSION_ID),
    requests: 0,
    up: true,
    beforeExpiry: () => {},
    afterExpiry: async (_session: FakeSession) => {},
    openSessions: () =>
      [...sessions.values()].flatMap(({ id, status }) => (status === "open" ? [id] : [])),
    reply: async ({ method, path }: { method: string; path: string }): Promise<FakeStripeReply> => {
      account.requests += 1;

      if (!account.up) {
        return { status: 503, body: JSON.stringify({ error: { type: "api_error" } }) };
      }

      if (method === "POST" && path === "/v1/checkout/sessions") {
        return { status: 200, body: JSON.stringify(open(`cs_replacement_${sessions.size}`)) };
      }

      if (path.startsWith("/v1/payment_intents/")) {
        return {
          status: 200,
          body: JSON.stringify({ object: "payment_intent", status: "processing" }),
        };
      }

      const session = sessions.get(path.split("/")[4] ?? "");

      if (!session) throw new Error(`Unexpected Stripe request ${method} ${path}`);

      if (method === "POST") {
        account.beforeExpiry();

        if (session.status !== "open") {
          return {
            status: 400,
            body: JSON.stringify({ error: { type: "invalid_request_error" } }),
          };
        }

        Object.assign(session, { status: "expired", url: null });
        await account.afterExpiry(session);
      }

      return { status: 200, body: JSON.stringify(session) };
    },
  };

  return account;
}

async function openCheckoutElsewhere(options: Parameters<typeof openCheckout>[0] = {}) {
  vi.useRealTimers();

  const opened = await openCheckout(options);

  const correctedForm = async () => ({
    ...opened.submission,
    attendeeName: "Ana Marie Ngata",
    ...(await insertVerificationCode(opened.t, {
      eventSlug: opened.event.slug,
      email: opened.submission.attendeeEmail,
    })),
  });

  const newTab = async () => ({ ...(await correctedForm()), submissionKey: nextSubmissionKey() });

  return { ...opened, newTab, correctedForm, stripe: fakeStripeAccount() };
}

const REPLACEMENTS = ["newTab", "correctedForm"] as const;

test.each(REPLACEMENTS)(
  "a %s replaces an open payment for the last seat and the last use of a discount code",
  async (from) => {
    const {
      t,
      event,
      [from]: replace,
      stripe,
    } = await openCheckoutElsewhere({ discountCode: "LASTONE" });

    await withFakeStripe(stripe.reply, async () => {
      await expect(
        t.action(api.checkouts.actions.createCheckout, {
          ...(await replace()),
          discountCode: "LASTONE",
        }),
      ).resolves.toEqual({
        kind: "redirect",
        url: "https://checkout.stripe.test/cs_replacement_1",
      });
    });

    await deliverWebhook(t, "checkout.session.expired", expiredSession());
    expect(stripe.first.status).toBe("expired");
    expect(stripe.openSessions()).toEqual(["cs_replacement_1"]);
    expect(await seatOutcome(t, event._id)).toEqual({
      held: 1,
      registered: 0,
      tickets: 0,
      checkouts: ["expired", "pending"],
    });

    const replacement = await t.run(
      async (ctx) => await ctx.db.query("checkoutSessions").order("desc").first(),
    );

    const code = await t.run(async (ctx) => await ctx.db.query("discountCodes").first());

    expect(replacement?.attendeeName).toBe("Ana Marie Ngata");
    expect(code?.usedCount).toBe(1);
  },
);

test("a corrected form is told the event is full when someone else takes the seat while the first payment closes", async () => {
  const { t, event, correctedForm, stripe } = await openCheckoutElsewhere();

  stripe.afterExpiry = async () => {
    await deliverWebhook(t, "checkout.session.expired", expiredSession());
    await prepareVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Wiremu Pere",
      attendeeEmail: "wiremu@example.com",
      answers: {},
      submissionKey: nextSubmissionKey(),
    });
  };

  await withFakeStripe(stripe.reply, async () => {
    expect(await t.action(api.checkouts.actions.createCheckout, await correctedForm())).toEqual({
      kind: "full",
    });
  });

  expect(stripe.openSessions()).toEqual([]);
  expect(await seatOutcome(t, event._id)).toMatchObject({ held: 1 });
});

const TICKET_READY = { kind: "registered", accessToken: expect.any(String) };

const SUCCESS_PAGE = {
  kind: "redirect",
  url: expect.stringMatching(/\/success\?cs=cs_overflow_refund$/u),
};

const PAID_ALREADY = {
  race: "was paid already",
  payment: PAID,
  paidDuringClose: false,
  outcome: TICKET_READY,
  ends: TICKETED,
  webhook: "checkout.session.completed" as const,
};

test.each([
  { ...PAID_ALREADY, from: "correctedForm" as const },
  {
    race: "is paid while being closed",
    payment: PAID,
    paidDuringClose: true,
    outcome: TICKET_READY,
    ends: TICKETED,
    webhook: "checkout.session.completed" as const,
    from: "correctedForm" as const,
  },
  {
    race: "has a delayed payment settling",
    payment: SETTLING,
    paidDuringClose: false,
    outcome: SUCCESS_PAGE,
    ends: HELD,
    webhook: "checkout.session.async_payment_succeeded" as const,
    from: "correctedForm" as const,
  },
  { ...PAID_ALREADY, from: "newTab" as const },
])(
  "a $from opens no second payment when the first $race",
  async ({ from, payment, paidDuringClose, outcome, ends, webhook }) => {
    const { t, event, [from]: replace, stripe } = await openCheckoutElsewhere();
    const pay = () => void Object.assign(stripe.first, payment);

    if (paidDuringClose) stripe.beforeExpiry = pay;
    else pay();

    await withFakeStripe(stripe.reply, async () => {
      expect(await t.action(api.checkouts.actions.createCheckout, await replace())).toEqual(
        outcome,
      );
    });

    expect(stripe.openSessions()).toEqual([]);
    expect(await seatOutcome(t, event._id)).toEqual(ends);

    await deliverWebhook(t, webhook, paidSession());
    expect(await seatOutcome(t, event._id)).toEqual(TICKETED);
  },
);

test("a new tab that finds the first payment paid gets its ticket again on retry, and its code opens nothing else", async () => {
  const { t, newTab, stripe } = await openCheckoutElsewhere();
  const tab = await newTab();

  Object.assign(stripe.first, PAID);

  await withFakeStripe(stripe.reply, async () => {
    const first = await t.action(api.checkouts.actions.createCheckout, tab);

    expect(first).toEqual(TICKET_READY);
    expect(await t.action(api.checkouts.actions.createCheckout, tab)).toEqual(first);
    expect(
      await t.action(api.checkouts.actions.createCheckout, {
        ...tab,
        submissionKey: nextSubmissionKey(),
      }),
    ).toMatchObject({ kind: "code-rejected" });
  });

  expect(stripe.openSessions()).toEqual([]);
});

test("when two different keys race with the same unused code against a paid session, only one gets the ticket", async () => {
  const { t, newTab, stripe } = await openCheckoutElsewhere();
  const first = await newTab();
  const second = { ...first, submissionKey: nextSubmissionKey() };
  const bothAtStripe = Promise.withResolvers<void>();
  let sessionReads = 0;

  Object.assign(stripe.first, PAID);

  await withFakeStripe(
    async (request) => {
      if (request.method === "GET" && request.path.startsWith("/v1/checkout/sessions/")) {
        sessionReads += 1;

        if (sessionReads === 2) bothAtStripe.resolve();

        await bothAtStripe.promise;
      }

      return await stripe.reply(request);
    },
    async () => {
      const outcomes = await Promise.all([
        t.action(api.checkouts.actions.createCheckout, first),
        t.action(api.checkouts.actions.createCheckout, second),
      ]);

      expect(sessionReads).toBe(2);
      expect(outcomes.filter((outcome) => outcome.kind === "registered")).toEqual([TICKET_READY]);
      expect(outcomes.filter((outcome) => outcome.kind === "code-rejected")).toHaveLength(1);
    },
  );
});

test.each([
  { change: "email", allowMultipleRegistrationsPerEmail: false },
  { change: "name", allowMultipleRegistrationsPerEmail: true },
])(
  "repeating a form with a corrected $change returns the ticket the first payment bought",
  async ({ change, allowMultipleRegistrationsPerEmail }) => {
    const { t, event, correctedForm, stripe } = await openCheckoutElsewhere({
      capacity: 5,
      allowMultipleRegistrationsPerEmail,
    });

    const attendeeEmail = "ana.ngata@example.com";

    const corrected =
      change === "email"
        ? {
            ...(await correctedForm()),
            attendeeEmail,
            ...(await insertVerificationCode(t, { eventSlug: event.slug, email: attendeeEmail })),
          }
        : await correctedForm();

    Object.assign(stripe.first, PAID);

    await withFakeStripe(stripe.reply, async () => {
      const first = await t.action(api.checkouts.actions.createCheckout, corrected);

      expect(first).toEqual(TICKET_READY);
      expect(await t.action(api.checkouts.actions.createCheckout, corrected)).toEqual(first);
    });

    expect(stripe.openSessions()).toEqual([]);
    expect(await seatOutcome(t, event._id)).toEqual(TICKETED);
  },
);

test("two new tabs at once end with one open payment and one held seat", async () => {
  const { t, event, newTab, stripe } = await openCheckoutElsewhere();

  await withFakeStripe(stripe.reply, async () => {
    const tabs = [await newTab(), await newTab()];

    const outcomes = await Promise.allSettled(
      tabs.map(async (tab) => await t.action(api.checkouts.actions.createCheckout, tab)),
    );

    expect(outcomes.map(({ status }) => status)).toContain("fulfilled");
    await vi.waitFor(() => expect(stripe.openSessions()).toHaveLength(1));
  });

  expect(await seatOutcome(t, event._id)).toMatchObject({ held: 1, tickets: 0 });

  const pending = await t.run(async (ctx) =>
    (await ctx.db.query("checkoutSessions").take(10)).filter(({ status }) => status === "pending"),
  );

  expect(pending.map(({ stripeSessionId }) => stripeSessionId)).toEqual(stripe.openSessions());
});

test("a slower new tab is refused once a faster one has opened its payment, which can still be cancelled", async () => {
  const { t, event, newTab, stripe } = await openCheckoutElsewhere();
  const slower = await newTab();
  const faster = await newTab();
  const createCheckout = api.checkouts.actions.createCheckout;

  stripe.afterExpiry = async () => {
    stripe.afterExpiry = async () => {};

    await expect(t.action(createCheckout, faster)).resolves.toMatchObject({ kind: "redirect" });
  };

  await withFakeStripe(stripe.reply, async () => {
    await expect(t.action(createCheckout, slower)).rejects.toMatchObject({
      name: "ConvexError",
      data: "A checkout for this email is already in progress. Complete it or try again shortly.",
    });
    expect(stripe.openSessions()).toEqual(["cs_replacement_1"]);

    const winner = await t.run(
      async (ctx) => await ctx.db.query("checkoutSessions").order("desc").first(),
    );

    expect(winner?.submissionKey).toBe(faster.submissionKey);
    expect(
      await t.action(api.checkouts.actions.cancelCheckout, {
        submissionKey: faster.submissionKey,
        checkoutId: winner?._id ?? "",
      }),
    ).toEqual({ kind: "released" });
  });

  expect(await seatOutcome(t, event._id)).toMatchObject({ held: 0 });
});

test.each(REPLACEMENTS)(
  "when Stripe is down a %s leaves the first payment its seat, and the same code works afterwards",
  async (from) => {
    const { t, event, [from]: replace, stripe } = await openCheckoutElsewhere();
    const tab = await replace();

    stripe.up = false;

    await withFakeStripe(stripe.reply, async () => {
      await expect(t.action(api.checkouts.actions.createCheckout, tab)).rejects.toMatchObject({
        name: "ConvexError",
        data: "We could not confirm with Stripe that your earlier checkout is closed. Try again shortly.",
      });
      expect(stripe.openSessions()).toEqual([STRIPE_SESSION_ID]);
      expect(await seatOutcome(t, event._id)).toEqual(HELD);

      stripe.up = true;
      await expect(t.action(api.checkouts.actions.createCheckout, tab)).resolves.toMatchObject({
        kind: "redirect",
      });
    });

    expect(stripe.openSessions()).toEqual(["cs_replacement_1"]);
    expect(await seatOutcome(t, event._id)).toMatchObject({ held: 1 });
  },
);

test("a submission that is refused leaves the first payment open and never calls Stripe", async () => {
  const { t, event, newTab, stripe } = await openCheckoutElsewhere();
  const tab = await newTab();
  const createCheckout = api.checkouts.actions.createCheckout;

  const otherEmail = await insertVerificationCode(t, {
    eventSlug: event.slug,
    email: "wiremu@example.com",
  });

  await withFakeStripe(stripe.reply, async () => {
    for (const refused of [
      { ...tab, verificationCode: "000000" },
      { ...tab, ...otherEmail },
    ]) {
      expect(await t.action(createCheckout, refused)).toEqual({
        kind: "code-rejected",
        message: expect.any(String),
      });
    }

    expect(await t.action(createCheckout, { ...tab, discountCode: "NOPE" })).toMatchObject({
      kind: "discount-code-rejected",
    });
  });

  expect(stripe.requests).toBe(0);
  expect(await seatOutcome(t, event._id)).toEqual(HELD);
});
