/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Id } from "./_generated/dataModel";
import { runOverflowRefund, runRefundStatusCheck, type RefundStripe } from "./checkoutsActions";
import schema from "./schema";
import { insertEvent, insertOrganization, nextSubmissionKey } from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const STRIPE_SESSION_ID = "cs_overflow_refund";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

// A faithful fake of the narrow Stripe port the refund flow depends on.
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
      status: "refunded",
      seatHeld: false,
      stripeSessionId: STRIPE_SESSION_ID,
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000),
      expiresAt: now,
      updatedAt: now,
    });
  });

  return { t, checkoutId };
}

async function readCheckout(t: ReturnType<typeof convexTest>, checkoutId: Id<"checkoutSessions">) {
  return await t.run(async (ctx) => await ctx.db.get("checkoutSessions", checkoutId));
}

async function pendingJobs(t: ReturnType<typeof convexTest>, name: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending" && job.name.includes(name),
    ),
  );
}

async function pendingStatusChecks(t: ReturnType<typeof convexTest>) {
  return await pendingJobs(t, "checkRefundStatus");
}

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

  expect(checkout?.refundedAt).toBeDefined();
  expect(checkout?.refundFailedAt).toBeUndefined();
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

  // Pending is not done: neither a success nor a failure is recorded yet, and
  // the first follow-up check is an hour away.
  expect(pending?.refundedAt).toBeUndefined();
  expect(pending?.refundFailedAt).toBeUndefined();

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

  expect(settled?.refundedAt).toBeDefined();
  expect(settled?.refundFailedAt).toBeUndefined();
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

  expect((await readCheckout(t, checkoutId))?.refundFailedAt).toBeUndefined();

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

  expect(failed?.refundFailedAt).toBeDefined();
  expect(failed?.refundedAt).toBeUndefined();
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

  expect(failed?.refundFailedAt).toBeDefined();
  expect(failed?.refundedAt).toBeUndefined();
  expect(await pendingStatusChecks(t)).toHaveLength(0);
});

// What getStripe() throws when STRIPE_SECRET_KEY is missing.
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

  expect(checkout?.refundedAt).toBeUndefined();
  expect(checkout?.refundFailedAt).toBeUndefined();
  expect(await pendingJobs(t, "refundOverflowPayment")).toHaveLength(1);
});
