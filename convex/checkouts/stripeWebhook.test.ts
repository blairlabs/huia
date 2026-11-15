/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { insertEvent, insertOrganization, nextSubmissionKey } from "@/convex/test/lecternFixtures";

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

  const prepared = await t.mutation(internal.checkouts.lifecycle.prepare, {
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
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const args = { stripeSessionId: "cs_reconcile" };
  expect(await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, args)).toBe(
    true,
  );
  expect(await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, args)).toBe(
    false,
  );
  vi.advanceTimersByTime(15_000);
  expect(await t.mutation(internal.checkouts.reconciliation.reserveReconciliation, args)).toBe(
    true,
  );
});
