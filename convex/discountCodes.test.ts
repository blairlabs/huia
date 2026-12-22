/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import { DISCOUNT_CODE_REJECTED_MESSAGE, deriveDiscountCodeState } from "@/shared/discount-codes";
import type { DiscountCodeCounters } from "@/shared/discount-codes";
import schema from "@/convex/schema";
import { reserveDiscountUse } from "@/convex/discountCodes";
import { applyCheckoutEvent } from "@/convex/checkouts/transitions";
import { hashVerificationRequest } from "@/convex/lib/verificationCodes";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertExpiredCheckout,
  insertOrganization,
  insertRegistration,
  insertVerificationCode,
  nextSubmissionKey,
  prepareVerified,
} from "@/convex/test/huiaFixtures";
import { VERIFICATION_CODE_REJECTION_MESSAGES } from "@/shared/verification-code";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const CHECKOUT_TTL_MS = 35 * 60 * 1000;

const NOW = Date.parse("2026-10-28T09:00:00.000Z");

function counters(overrides: Partial<DiscountCodeCounters> = {}): DiscountCodeCounters {
  return { active: true, usedCount: 0, ...overrides };
}

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function setUpEventWithCode(window: { validFrom?: number; validUntil?: number } = {}) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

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
      ...window,
    });

    return { event: seededEvent, code: seededCode };
  });

  return { t, event, code };
}

async function setUpEventWithAdmin() {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seededEvent = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    const { user } = await insertAdmin(ctx, organization._id);

    return { event: seededEvent, user };
  });

  return { t, event: seeded.event, asAdmin: t.withIdentity({ subject: seeded.user.subject }) };
}

function prepareCheckout(
  t: TestConvexApp,
  eventSlug: string,
  email: string,
  submissionKey: string,
) {
  return prepareVerified(t, {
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
  ).rejects.toThrow(DISCOUNT_CODE_REJECTED_MESSAGE);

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
  const { t, event, code } = await setUpEventWithCode({
    validFrom: Date.parse("2026-10-29T09:00:00.000Z"),
  });

  await expect(
    prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey()),
  ).rejects.toThrow(DISCOUNT_CODE_REJECTED_MESSAGE);

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.usedCount).toBe(0);
});

test("a discount code is open at its validFrom instant", async () => {
  const { t, event } = await setUpEventWithCode({ validFrom: Date.now() });

  const prepared = await prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey());

  expect(prepared.kind).toBe("paid");
});

test("a discount code cannot be used after its validity window closes", async () => {
  const { t, event, code } = await setUpEventWithCode({
    validUntil: Date.parse("2026-10-27T09:00:00.000Z"),
  });

  await expect(
    prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey()),
  ).rejects.toThrow(DISCOUNT_CODE_REJECTED_MESSAGE);

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.usedCount).toBe(0);
});

test("a discount code expires at its validUntil instant", async () => {
  const { t, event } = await setUpEventWithCode({ validUntil: Date.now() });

  await expect(
    prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey()),
  ).rejects.toThrow(DISCOUNT_CODE_REJECTED_MESSAGE);
});

test("a discount code inside its validity window can be used", async () => {
  const { t, event } = await setUpEventWithCode({
    validFrom: Date.parse("2026-10-28T08:00:00.000Z"),
    validUntil: Date.parse("2026-10-28T10:00:00.000Z"),
  });

  const prepared = await prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey());

  expect(prepared.kind).toBe("paid");
});

test("an admin cannot save a validity window that ends before it starts", async () => {
  const { event, asAdmin } = await setUpEventWithAdmin();

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "SUMMERSALE",
      type: "percent",
      value: 20,
      validFrom: Date.parse("2026-11-02T00:00:00.000Z"),
      validUntil: Date.parse("2026-11-01T00:00:00.000Z"),
      active: true,
    }),
  ).rejects.toThrow("The validity window must end after it starts");
});

test("an admin cannot save a validity window with timestamps that are not dates", async () => {
  const { event, asAdmin } = await setUpEventWithAdmin();

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "SUMMERSALE",
      type: "percent",
      value: 20,
      validFrom: 1e20,
      active: true,
    }),
  ).rejects.toThrow("The validity window start must be a valid date and time");

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "SUMMERSALE",
      type: "percent",
      value: 20,
      validUntil: 1e20,
      active: true,
    }),
  ).rejects.toThrow("The validity window end must be a valid date and time");
});

test("updating one edge validates against the stored other edge", async () => {
  const { t, event, asAdmin } = await setUpEventWithAdmin();

  const code = await t.run(
    async (ctx) =>
      await insertDiscountCode(ctx, {
        event,
        code: "SAVE",
        validFrom: Date.parse("2026-11-01T00:00:00.000Z"),
        validUntil: Date.parse("2026-11-03T00:00:00.000Z"),
      }),
  );

  await expect(
    asAdmin.mutation(api.discountCodes.update, {
      discountCodeId: code._id,
      validUntil: Date.parse("2026-10-31T00:00:00.000Z"),
    }),
  ).rejects.toThrow("The validity window must end after it starts");
});

test("clearing one edge with null keeps the other edge", async () => {
  const { t, event, asAdmin } = await setUpEventWithAdmin();

  const validUntil = Date.parse("2026-11-03T00:00:00.000Z");

  const code = await t.run(
    async (ctx) =>
      await insertDiscountCode(ctx, {
        event,
        code: "SAVE",
        validFrom: Date.parse("2026-11-01T00:00:00.000Z"),
        validUntil,
      }),
  );

  await asAdmin.mutation(api.discountCodes.update, {
    discountCodeId: code._id,
    validFrom: null,
  });

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.validFrom).toBeUndefined();
  expect(stored?.validUntil).toBe(validUntil);
});

test("sweepExpired releases discounts and only reschedules when the batch is full", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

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

test("an admin cannot save a fractional maxUses", async () => {
  const { event, asAdmin } = await setUpEventWithAdmin();

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "SUMMERSALE",
      type: "percent",
      value: 20,
      maxUses: 1.5,
      active: true,
    }),
  ).rejects.toThrow("Max uses must be a whole number of at least 1");

  const codeId = await asAdmin.mutation(api.discountCodes.create, {
    eventId: event._id,
    code: "SUMMERSALE",
    type: "percent",
    value: 20,
    active: true,
  });

  await expect(
    asAdmin.mutation(api.discountCodes.update, { discountCodeId: codeId, maxUses: 1.5 }),
  ).rejects.toThrow("Max uses must be a whole number of at least 1");
});

const CODE_REQUIRED = { path: ["code"], message: "Code is required" };
const CODE_TOO_SHORT = { path: ["code"], message: "Code must be at least 8 characters" };

const CODE_CHARACTERS = {
  path: ["code"],
  message: "Code can only use letters, numbers, - and _",
};

const VALUE_NOT_WHOLE = {
  path: ["value"],
  message: "Discount value must be a whole number of 0 or more",
};

const MAX_USES_NOT_WHOLE = {
  path: ["maxUses"],
  message: "Max uses must be a whole number of at least 1",
};

test.each([
  { args: { code: "  " }, issues: [CODE_REQUIRED, CODE_TOO_SHORT, CODE_CHARACTERS] },
  { args: { code: " save10 " }, issues: [CODE_TOO_SHORT] },
  { args: { code: "summer sale" }, issues: [CODE_CHARACTERS] },
  { args: { code: "ßßßß" }, issues: [CODE_TOO_SHORT, CODE_CHARACTERS] },
  { args: { value: -1 }, issues: [VALUE_NOT_WHOLE] },
  { args: { value: 1.5 }, issues: [VALUE_NOT_WHOLE] },
  { args: { value: Number.NaN }, issues: [VALUE_NOT_WHOLE] },
  { args: { maxUses: 0 }, issues: [MAX_USES_NOT_WHOLE] },
  { args: { maxUses: Number.MAX_SAFE_INTEGER + 1 }, issues: [MAX_USES_NOT_WHOLE] },
  {
    args: { code: "a", value: 1.5, maxUses: 0 },
    issues: [CODE_TOO_SHORT, VALUE_NOT_WHOLE, MAX_USES_NOT_WHOLE],
  },
  {
    args: { value: 101 },
    issues: [{ path: ["value"], message: "Enter a whole percent between 1 and 100" }],
  },
])("create and update reject $args with field issues", async ({ args, issues }) => {
  const { t, event, asAdmin } = await setUpEventWithAdmin();
  const code = await t.run(async (ctx) => await insertDiscountCode(ctx, { event, code: "SAVE" }));

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "SUMMERSALE",
      type: "percent",
      value: 20,
      active: true,
      ...args,
    }),
  ).rejects.toHaveProperty("data", { ZodError: issues });

  await expect(
    asAdmin.mutation(api.discountCodes.update, {
      discountCodeId: code._id,
      type: "percent",
      ...args,
    }),
  ).rejects.toHaveProperty("data", { ZodError: issues });

  const stored = await t.run(async (ctx) => await ctx.db.query("discountCodes").collect());
  expect(stored).toEqual([code]);
});

test("create and update store a code trimmed and uppercased, and null clears the use cap", async () => {
  const { t, event, asAdmin } = await setUpEventWithAdmin();

  const discountCodeId = await asAdmin.mutation(api.discountCodes.create, {
    eventId: event._id,
    code: " summer_sale ",
    type: "percent",
    value: 20,
    maxUses: 3,
    active: true,
  });

  const stored = async () =>
    await t.run(async (ctx) => await ctx.db.get("discountCodes", discountCodeId));

  await expect(stored()).resolves.toMatchObject({ code: "SUMMER_SALE", maxUses: 3 });

  await asAdmin.mutation(api.discountCodes.update, {
    discountCodeId,
    code: " winter-sale ",
    maxUses: null,
  });

  const updated = await stored();
  expect(updated).toMatchObject({ code: "WINTER-SALE", value: 20 });
  expect(updated).not.toHaveProperty("maxUses");
});

test("deriveDiscountCodeState names every validity and usage boundary", () => {
  expect(deriveDiscountCodeState(counters(), NOW)).toEqual({ kind: "active" });
  expect(
    deriveDiscountCodeState(
      counters({ active: false, validFrom: NOW + 1, maxUses: 1, usedCount: 1 }),
      NOW,
    ),
  ).toEqual({ kind: "inactive" });
  expect(deriveDiscountCodeState(counters({ validFrom: NOW + 1 }), NOW)).toEqual({
    kind: "scheduled",
    validFrom: NOW + 1,
  });
  expect(deriveDiscountCodeState(counters({ validFrom: NOW }), NOW)).toEqual({ kind: "active" });
  expect(deriveDiscountCodeState(counters({ validUntil: NOW }), NOW)).toEqual({
    kind: "expired",
    validUntil: NOW,
  });
  expect(
    deriveDiscountCodeState(counters({ validUntil: NOW - 1, maxUses: 1, usedCount: 1 }), NOW),
  ).toEqual({ kind: "expired", validUntil: NOW - 1 });
  expect(deriveDiscountCodeState(counters({ validUntil: NOW + 1 }), NOW)).toEqual({
    kind: "active",
  });
  expect(deriveDiscountCodeState(counters({ maxUses: 2, usedCount: 2 }), NOW)).toEqual({
    kind: "exhausted",
    maxUses: 2,
  });
  expect(deriveDiscountCodeState(counters({ maxUses: 2, usedCount: 2 }), NOW, 1)).toEqual({
    kind: "active",
  });
  expect(deriveDiscountCodeState(counters({ maxUses: 2, usedCount: 3 }), NOW, 0)).toEqual({
    kind: "exhausted",
    maxUses: 2,
  });
});

test("a retry of a discounted Checkout reuses its own reserved use", async () => {
  const { t, event, code } = await setUpEventWithCode();
  const submissionKey = nextSubmissionKey();

  const first = await prepareCheckout(t, event.slug, "ana@example.com", submissionKey);

  if (first.kind !== "paid") throw new Error("Expected a paid checkout");

  const retry = await prepareCheckout(t, event.slug, "ana@example.com", submissionKey);

  expect(retry).toMatchObject({ kind: "paid", checkoutId: first.checkoutId });

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.usedCount).toBe(1);
});

test("one Verification code funds at most five failed discount code guesses, all with one message", async () => {
  const { t, event } = await setUpEventWithCode();
  const now = Date.now();

  await t.run(async (ctx) => {
    await insertDiscountCode(ctx, { event, code: "SOON", validFrom: now + 60_000 });
    await insertDiscountCode(ctx, { event, code: "OLD", validUntil: now - 60_000 });
    await insertDiscountCode(ctx, { event, code: "USED", maxUses: 1, usedCount: 1 });
    await insertDiscountCode(ctx, { event, code: "PROMO50" });

    const off = await insertDiscountCode(ctx, { event, code: "OFF" });
    await ctx.db.patch("discountCodes", off._id, { active: false });
  });

  const attacker = "mallory@example.com";

  const verification = await insertVerificationCode(t, {
    eventSlug: event.slug,
    email: attacker,
  });

  const requestHash = await hashVerificationRequest(verification.verificationRequest);

  const guess = async (discountCode: string) =>
    await t.action(api.checkouts.actions.createCheckout, {
      eventSlug: event.slug,
      attendeeName: "Mallory",
      attendeeEmail: attacker,
      answers: {},
      discountCode,
      submissionKey: nextSubmissionKey(),
      ...verification,
    });

  const refused = { kind: "discount-code-rejected", message: DISCOUNT_CODE_REJECTED_MESSAGE };

  expect(await guess("OFF")).toEqual(refused);
  expect(await guess("SOON")).toEqual(refused);
  expect(await guess("OLD")).toEqual(refused);
  expect(await guess("USED")).toEqual(refused);

  const lockedOut = {
    kind: "code-rejected",
    message: VERIFICATION_CODE_REJECTION_MESSAGES["locked-out"],
  };

  expect(await guess("WRONG")).toEqual(lockedOut);
  expect(await guess("PROMO50")).toEqual(lockedOut);

  const stored = await t.run(async (ctx) => ({
    code: await ctx.db
      .query("verificationCodes")
      .withIndex("by_request_hash", (q) => q.eq("requestHash", requestHash))
      .unique(),
    checkouts: await ctx.db.query("checkoutSessions").take(1),
    promo: await ctx.db
      .query("discountCodes")
      .withIndex("by_event_and_code", (q) => q.eq("eventId", event._id).eq("code", "PROMO50"))
      .unique(),
  }));

  expect(stored.code?.failedAttempts).toBe(5);
  expect(stored.checkouts).toEqual([]);
  expect(stored.promo?.usedCount).toBe(0);
});

test("a mistyped discount code still lets the same Verification code check out", async () => {
  const { t, event, code } = await setUpEventWithCode();
  const email = "ana@example.com";
  const verification = await insertVerificationCode(t, { eventSlug: event.slug, email });
  const submissionKey = nextSubmissionKey();

  const prepare = async (discountCode: string) =>
    await t.mutation(internal.checkouts.lifecycle.prepare, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: email,
      answers: {},
      discountCode,
      submissionKey,
      ...verification,
      allowlistRevision: null,
    });

  expect(await prepare("SAVF")).toEqual({
    kind: "discount-code-rejected",
    message: DISCOUNT_CODE_REJECTED_MESSAGE,
  });
  expect(await prepare("SAVE")).toMatchObject({ kind: "paid", amountCents: 1_250 });

  const stored = await t.run(async (ctx) => await ctx.db.get("discountCodes", code._id));
  expect(stored?.usedCount).toBe(1);
});

test("a late payment is refunded when its released discount use was taken by another Checkout", async () => {
  const { t, event, code } = await setUpEventWithCode();

  const late = await prepareCheckout(t, event.slug, "ana@example.com", nextSubmissionKey());

  if (late.kind !== "paid") throw new Error("Expected a paid checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: late.checkoutId,
    stripeSessionId: "cs_late_discount",
  });

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const second = await prepareCheckout(t, event.slug, "bea@example.com", nextSubmissionKey());
  expect(second.kind).toBe("paid");

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_late_discount",
  });

  expect(completed).toEqual({ kind: "refunded" });

  const stored = await t.run(async (ctx) => ({
    code: await ctx.db.get("discountCodes", code._id),
    checkout: await ctx.db.get("checkoutSessions", late.checkoutId),
    registrations: await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .take(2),
  }));

  expect(stored.code?.usedCount).toBe(1);
  expect(stored.checkout?.status).toBe("refunded");
  expect(stored.registrations).toEqual([]);
});

test("a full Event gives a correct and a wrong discount code the same result and the same attempt cost", async () => {
  const { t, event } = await setUpEventWithCode();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { capacity: 1, registeredCount: 1 });
  });

  const outcomeFor = async (email: string, discountCode: string) => {
    const verification = await insertVerificationCode(t, { eventSlug: event.slug, email });
    const requestHash = await hashVerificationRequest(verification.verificationRequest);

    const result = await t.mutation(internal.checkouts.lifecycle.prepare, {
      eventSlug: event.slug,
      attendeeName: "Mallory",
      attendeeEmail: email,
      answers: {},
      discountCode,
      submissionKey: nextSubmissionKey(),
      ...verification,
      allowlistRevision: null,
    });

    const stored = await t.run(
      async (ctx) =>
        await ctx.db
          .query("verificationCodes")
          .withIndex("by_request_hash", (q) => q.eq("requestHash", requestHash))
          .unique(),
    );

    return { result, failedAttempts: stored?.failedAttempts };
  };

  const correct = await outcomeFor("correct@example.com", "SAVE");
  const wrong = await outcomeFor("wrong@example.com", "WRONG");

  expect(correct.result).toEqual({ kind: "full" });
  expect(wrong).toEqual(correct);
});

test("an admin cannot save a code shorter than the minimum length", async () => {
  const { event, asAdmin } = await setUpEventWithAdmin();

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "SAVE10",
      type: "percent",
      value: 20,
      active: true,
    }),
  ).rejects.toThrow("Code must be at least 8 characters");

  const codeId = await asAdmin.mutation(api.discountCodes.create, {
    eventId: event._id,
    code: "SUMMERSALE",
    type: "percent",
    value: 20,
    active: true,
  });

  await expect(
    asAdmin.mutation(api.discountCodes.update, { discountCodeId: codeId, code: "SAVE10" }),
  ).rejects.toThrow("Code must be at least 8 characters");
});

test("an admin cannot save a code with characters outside letters, numbers, - and _", async () => {
  const { event, asAdmin } = await setUpEventWithAdmin();

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "mcp space code",
      type: "percent",
      value: 20,
      active: true,
    }),
  ).rejects.toThrow("Code can only use letters, numbers, - and _");

  const codeId = await asAdmin.mutation(api.discountCodes.create, {
    eventId: event._id,
    code: "SUMMER-SALE_25",
    type: "percent",
    value: 20,
    active: true,
  });

  await expect(
    asAdmin.mutation(api.discountCodes.update, { discountCodeId: codeId, code: "SUMMER SALE" }),
  ).rejects.toThrow("Code can only use letters, numbers, - and _");
});

test("an admin cannot save a value on a free discount code", async () => {
  const { t, event, asAdmin } = await setUpEventWithAdmin();

  await expect(
    asAdmin.mutation(api.discountCodes.create, {
      eventId: event._id,
      code: "FREE_TICKET",
      type: "free",
      value: 5,
      active: true,
    }),
  ).rejects.toThrow("Free tickets don't take a value; omit it or pass 0");

  const code = await t.run(
    async (ctx) => await insertDiscountCode(ctx, { event, code: "FREE_TICKET", type: "free" }),
  );

  await expect(
    asAdmin.mutation(api.discountCodes.update, { discountCodeId: code._id, value: 5 }),
  ).rejects.toThrow("Free tickets don't take a value; omit it or pass 0");
});

test("a free discount code saves with value 0, including an amount code changing to free without a value", async () => {
  const { t, event, asAdmin } = await setUpEventWithAdmin();

  const freeId = await asAdmin.mutation(api.discountCodes.create, {
    eventId: event._id,
    code: "FREE_TICKET",
    type: "free",
    value: 0,
    active: true,
  });

  const amount = await t.run(
    async (ctx) =>
      await insertDiscountCode(ctx, { event, code: "SAVE_MONEY", type: "amount", value: 500 }),
  );

  await asAdmin.mutation(api.discountCodes.update, { discountCodeId: amount._id, type: "free" });

  const stored = await t.run(async (ctx) => ({
    free: await ctx.db.get("discountCodes", freeId),
    changed: await ctx.db.get("discountCodes", amount._id),
  }));

  expect(stored.free?.value).toBe(0);
  expect(stored.changed?.type).toBe("free");
  expect(stored.changed?.value).toBe(0);
});

test("reserving a Discount Code use reports reserved, exhausted, and missing codes as values", async () => {
  const { t, code } = await setUpEventWithCode();

  const outcomes = await t.run(async (ctx) => {
    const reserved = await reserveDiscountUse(ctx, code);
    const exhausted = await reserveDiscountUse(ctx, code);
    const usedCount = (await ctx.db.get("discountCodes", code._id))?.usedCount;

    await ctx.db.delete("discountCodes", code._id);

    return { reserved, exhausted, usedCount, missing: await reserveDiscountUse(ctx, code) };
  });

  expect(outcomes).toEqual({
    reserved: { kind: "reserved" },
    exhausted: { kind: "exhausted" },
    usedCount: 1,
    missing: { kind: "missing" },
  });
});

test("completing a Checkout that consumes an exhausted Discount Code is a defect", async () => {
  const { t, event, code } = await setUpEventWithCode();

  const completion = t.run(async (ctx) => {
    await ctx.db.patch("discountCodes", code._id, { usedCount: 1 });
    const { registration } = await insertRegistration(ctx, { event });
    const now = Date.now();

    const checkoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      searchText: "",
      fieldValues: {},
      discount: { codeId: code._id, code: code.code, amountCents: 500 },
      amountCents: 2_000,
      status: "pending",
      detail: { kind: "pending", seatHeld: false, discountReserved: false },
      submissionKey: nextSubmissionKey(),
      stripeSessionId: "cs_exhausted_discount",
      stripeExpiresAt: Math.floor(now / 1_000) + 3_600,
      expiresAt: now + 60_000,
      updatedAt: now,
    });

    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) throw new Error("Expected the seeded Checkout");

    await applyCheckoutEvent(ctx, checkout, {
      type: "checkout-completed",
      now,
      registrationId: registration._id,
    });
  });

  await expect(completion).rejects.toThrow(
    "Checkout completion consumed an exhausted Discount Code",
  );
});
