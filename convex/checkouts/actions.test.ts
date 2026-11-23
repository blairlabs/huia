/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  checkoutCustomText,
  checkoutPaymentIntentData,
  runOverflowRefund,
  runRefundStatusCheck,
  type OverflowRefundArgs,
  type RefundStatusArgs,
  type RefundStripe,
} from "@/convex/checkouts/actions";
import schema from "@/convex/schema";
import {
  POLICY_URL_MAX_CHARS,
  REFUND_POLICY_CUSTOM_TEXT_PREFIX,
  STRIPE_CUSTOM_TEXT_MAX_CHARS,
} from "@/shared/limits";
import { insertEvent, insertOrganization, nextSubmissionKey } from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const STRIPE_SESSION_ID = "cs_overflow_refund";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

function stripeDouble(overrides: Partial<RefundStripe> = {}): RefundStripe {
  return {
    retrievePaymentIntent: () => Promise.resolve("pi_overflow"),
    createRefund: () => Promise.resolve({ id: "re_overflow", status: "succeeded" }),
    retrieveRefund: () => Promise.resolve({ id: "re_overflow", status: "succeeded" }),
    ...overrides,
  };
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
  expect(refundOutcome(checkout)).not.toBe("failed");
  expect(await pendingStatusChecks(t)).toHaveLength(0);
});

test("waits for a pending refund, then records the later success", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({
          createRefund: () => Promise.resolve({ id: "re_pending", status: "pending" }),
        }),
        { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  const pending = await readCheckout(t, checkoutId);

  expect(refundOutcome(pending)).not.toBe("succeeded");
  expect(refundOutcome(pending)).not.toBe("failed");

  const scheduled = await pendingStatusChecks(t);

  expect(scheduled).toHaveLength(1);
  expect(scheduled[0]?.scheduledTime).toBe(Date.now() + 60 * 60 * 1000);

  await t.action(
    async (ctx) =>
      await runRefundStatusCheck(
        ctx,
        stripeDouble({
          retrieveRefund: () => Promise.resolve({ id: "re_pending", status: "succeeded" }),
        }),
        { checkoutId, refundId: "re_pending", attempt: 1 },
      ),
  );

  const settled = await readCheckout(t, checkoutId);

  expect(refundOutcome(settled)).toBe("succeeded");
  expect(refundOutcome(settled)).not.toBe("failed");
});

test("waits for a pending refund, then records the later failure", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({
          createRefund: () => Promise.resolve({ id: "re_pending", status: "requires_action" }),
        }),
        { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  expect(refundOutcome(await readCheckout(t, checkoutId))).not.toBe("failed");

  await t.action(
    async (ctx) =>
      await runRefundStatusCheck(
        ctx,
        stripeDouble({
          retrieveRefund: () => Promise.resolve({ id: "re_pending", status: "failed" }),
        }),
        { checkoutId, refundId: "re_pending", attempt: 1 },
      ),
  );

  const failed = await readCheckout(t, checkoutId);

  expect(refundOutcome(failed)).toBe("failed");
  expect(refundOutcome(failed)).not.toBe("succeeded");
});

test("records a refund Stripe rejects outright", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(
        ctx,
        stripeDouble({
          createRefund: () => Promise.resolve({ id: "re_failed", status: "failed" }),
        }),
        { checkoutId, stripeSessionId: STRIPE_SESSION_ID },
      ),
  );

  const failed = await readCheckout(t, checkoutId);

  expect(refundOutcome(failed)).toBe("failed");
  expect(refundOutcome(failed)).not.toBe("succeeded");
  expect(await pendingStatusChecks(t)).toHaveLength(0);
});

function stripeNotConfigured(): Promise<never> {
  return Promise.reject(new ConvexError("Stripe is not configured"));
}

test("retries a refund while Stripe is not configured instead of dropping it", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

  await t.action(
    async (ctx) =>
      await runOverflowRefund(ctx, stripeDouble({ retrievePaymentIntent: stripeNotConfigured }), {
        checkoutId,
        stripeSessionId: STRIPE_SESSION_ID,
      }),
  );

  const checkout = await readCheckout(t, checkoutId);

  expect(refundOutcome(checkout)).not.toBe("succeeded");
  expect(refundOutcome(checkout)).not.toBe("failed");
  expect(await pendingJobs(t, "refundOverflowPayment")).toHaveLength(1);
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

function transientStripeError(): Promise<never> {
  return Promise.reject(new Error("socket hang up"));
}

function stillPending(refundId: string) {
  return () => Promise.resolve({ id: refundId, status: "pending" });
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
    expect(refundOutcome(await readCheckout(t, checkoutId))).not.toBe("failed");

    await t.action(async (ctx) => await runRefundStatusCheck(ctx, stuck, statusCheck));
    next = await latestScheduledRun(t, "checkRefundStatus");
  }

  const gaveUp = await readCheckout(t, checkoutId);

  expect(refundOutcome(gaveUp)).toBe("failed");
  expect(refundOutcome(gaveUp)).not.toBe("succeeded");
  expect(checks).toBeGreaterThan(3);
  expect(waitedMs).toBeGreaterThanOrEqual(9 * 24 * 60 * 60 * 1000);
  expect(waitedMs).toBeLessThanOrEqual(11 * 24 * 60 * 60 * 1000);
});

test("keeps checking a pending refund through a transient Stripe error", async () => {
  const { t, checkoutId } = await setUpRefundedCheckout();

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

  expect(refundOutcome(checkout)).not.toBe("failed");
  expect(refundOutcome(checkout)).not.toBe("succeeded");
  expect(next?.args).toEqual({ checkoutId, refundId: "re_pending", attempt: 2 });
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

    expect(refundOutcome(await readCheckout(t, checkoutId))).not.toBe("failed");
    args = { checkoutId, stripeSessionId: STRIPE_SESSION_ID, attempt: next.attempt };
    expect(next.args).toEqual(args);
  }

  const gaveUp = await readCheckout(t, checkoutId);

  expect(attempts).toBeGreaterThan(1);
  expect(refundOutcome(gaveUp)).toBe("failed");
  expect(refundOutcome(gaveUp)).not.toBe("succeeded");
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
  expect(refundOutcome(refunded)).not.toBe("failed");
});
