/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertExpiredCheckout,
  insertOrganization,
  nextSubmissionKey,
} from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const CHECKOUT_TTL_MS = 35 * 60 * 1000;

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function setUpEventWithCode() {
  const t = convexTest(schema, modules);

  const { event, code } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seededEvent = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    const seededCode = await insertDiscountCode(ctx, {
      event: seededEvent,
      code: "SAVE",
      maxUses: 1,
    });

    return { event: seededEvent, code: seededCode };
  });

  return { t, event, code };
}

function prepareCheckout(
  t: ReturnType<typeof convexTest>,
  eventSlug: string,
  email: string,
  submissionKey: string,
) {
  return t.mutation(internal.checkouts.lifecycle.prepare, {
    eventSlug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    discountCode: "SAVE",
    submissionKey,
  });
}

test("a discount code cannot exceed maxUses when two checkouts race", async () => {
  const { t, event, code } = await setUpEventWithCode();

  const first = await prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey());
  expect(first.kind).toBe("paid");

  await expect(
    prepareCheckout(t, event.slug, "bea@example.com", nextSubmissionKey()),
  ).rejects.toThrow("This discount code has reached its usage limit");

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.usedCount).toBe(1);
});

test("an expired checkout releases its discount reservation", async () => {
  const { t, event, code } = await setUpEventWithCode();

  const first = await prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey());

  if (first.kind !== "paid") throw new Error("Expected a paid checkout");

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const expired = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", first.checkoutId),
    code: await ctx.db.get("discountCodes", code._id),
  }));

  expect(expired.checkout?.status).toBe("expired");
  expect(expired.code?.usedCount).toBe(0);

  const second = await prepareCheckout(t, event.slug, "bea@example.com", nextSubmissionKey());
  expect(second.kind).toBe("paid");

  const reservedAgain = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(reservedAgain?.usedCount).toBe(1);
});

test("a discount code cannot be used before its validity window opens", async () => {
  const t = convexTest(schema, modules);

  const { event, code } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seededEvent = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    const seededCode = await insertDiscountCode(ctx, {
      event: seededEvent,
      code: "SAVE",
      validFrom: Date.parse("2026-10-29T09:00:00.000Z"),
    });

    return { event: seededEvent, code: seededCode };
  });

  await expect(
    prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey()),
  ).rejects.toThrow("This discount code is not yet open");

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.usedCount).toBe(0);
});

test("a discount code cannot be used after its validity window closes", async () => {
  const t = convexTest(schema, modules);

  const { event, code } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seededEvent = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    const seededCode = await insertDiscountCode(ctx, {
      event: seededEvent,
      code: "SAVE",
      validUntil: Date.parse("2026-10-27T09:00:00.000Z"),
    });

    return { event: seededEvent, code: seededCode };
  });

  await expect(
    prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey()),
  ).rejects.toThrow("This discount code has expired");

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.usedCount).toBe(0);
});

test("a discount code inside its validity window can be used", async () => {
  const t = convexTest(schema, modules);

  const { event } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seededEvent = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    await insertDiscountCode(ctx, {
      event: seededEvent,
      code: "SAVE",
      validFrom: Date.parse("2026-10-28T08:00:00.000Z"),
      validUntil: Date.parse("2026-10-28T10:00:00.000Z"),
    });

    return { event: seededEvent };
  });

  const prepared = await prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey());

  expect(prepared.kind).toBe("paid");
});

test("an admin cannot save a validity window that ends before it starts", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seededEvent = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    const { user } = await insertAdmin(ctx, organization._id);

    return { event: seededEvent, user };
  });

  const asAdmin = t.withIdentity({ subject: seeded.user.subject });

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: seeded.event._id,
      code: "SAVE",
      type: "percent",
      value: 20,
      validFrom: Date.parse("2026-11-02T00:00:00.000Z"),
      validUntil: Date.parse("2026-11-01T00:00:00.000Z"),
      active: true,
    }),
  ).rejects.toThrow("The validity window must end after it starts");
});

test("sweepExpired releases discounts and only reschedules when the batch is full", async () => {
  const t = convexTest(schema, modules);

  const { event } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seededEvent = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    for (let index = 0; index < 100; index += 1) {
      const code = await insertDiscountCode(ctx, {
        event: seededEvent,
        code: `SWEEP_${index}`,
        maxUses: 1,
        usedCount: 1,
      });

      await insertExpiredCheckout(ctx, { event: seededEvent, discountCodeId: code._id });
    }

    return { event: seededEvent };
  });

  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const afterFullBatch = await t.run(async (ctx) => ({
    checkouts: await ctx.db.query("checkoutSessions").collect(),
    codes: await ctx.db.query("discountCodes").collect(),
    scheduled: (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending",
    ),
  }));

  expect(afterFullBatch.checkouts).toHaveLength(100);
  expect(afterFullBatch.checkouts.every((checkout) => checkout.status === "expired")).toBe(true);
  expect(afterFullBatch.codes.every((code) => code.usedCount === 0)).toBe(true);
  expect(afterFullBatch.scheduled).toHaveLength(1);

  await t.run(async (ctx) => {
    const code = await insertDiscountCode(ctx, {
      event,
      code: "SWEEP_EXTRA",
      maxUses: 1,
      usedCount: 1,
    });

    await insertExpiredCheckout(ctx, { event, discountCodeId: code._id });
  });
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const afterShortBatch = await t.run(async (ctx) => ({
    pendingCheckouts: await ctx.db
      .query("checkoutSessions")
      .withIndex("by_status_and_expiry", (q) => q.eq("status", "pending"))
      .collect(),
    codes: await ctx.db.query("discountCodes").collect(),
    scheduled: (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending",
    ),
  }));

  expect(afterShortBatch.pendingCheckouts).toHaveLength(0);
  expect(afterShortBatch.codes.every((code) => code.usedCount === 0)).toBe(true);
  expect(afterShortBatch.scheduled).toHaveLength(1);
});
