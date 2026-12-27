/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { deleteEventRevenue } from "@/convex/checkouts/revenue";
import { addRegistrationCounts, readRegistrationCounts } from "@/convex/lib/registrationCounts";
import schema from "@/convex/schema";
import { itemAt } from "@/shared/item-at-test-helper";
import { SESSION_ATTACH_LEASE_MS } from "@/shared/limits";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
  prepareVerified,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const CHECKOUT_TTL_MS = 35 * 60 * 1000;

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-23T09:00:00.000Z"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function seedPaidEvent() {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, ticketPriceCents: 2_500 });

    await insertDiscountCode(ctx, { event, code: "HALF", type: "percent", value: 50 });
    await insertDiscountCode(ctx, { event, code: "FREE", type: "percent", value: 100 });

    return { event, admin, helper };
  });

  return {
    t,
    ...seeded,
    asAdmin: t.withIdentity({ subject: seeded.admin.user.subject }),
    asHelper: t.withIdentity({ subject: seeded.helper.user.subject }),
  };
}

async function checkout(
  t: TestConvexApp,
  eventSlug: string,
  attendeeEmail: string,
  options: { discountCode?: string; stripeSessionId?: string } = {},
) {
  const prepared = await prepareVerified(t, {
    eventSlug,
    attendeeName: attendeeEmail,
    attendeeEmail,
    answers: {},
    discountCode: options.discountCode,
    submissionKey: nextSubmissionKey(),
  });

  if (prepared.kind !== "paid") return null;

  if (!options.stripeSessionId) return prepared.checkoutId;

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: options.stripeSessionId,
  });
  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: options.stripeSessionId,
  });

  return prepared.checkoutId;
}

async function requireCheckout(
  t: TestConvexApp,
  eventSlug: string,
  attendeeEmail: string,
  options: { stripeSessionId?: string } = {},
) {
  const checkoutId = await checkout(t, eventSlug, attendeeEmail, options);

  if (!checkoutId) throw new Error("Expected a paid Checkout");

  return checkoutId;
}

async function seedLedger() {
  const seeded = await seedPaidEvent();
  const { t, event } = seeded;

  const lapsedId = await requireCheckout(t, event.slug, "lapsed@example.com");
  vi.advanceTimersByTime(CHECKOUT_TTL_MS + 1);
  await t.mutation(internal.checkouts.lifecycle.releaseIfLapsed, { checkoutId: lapsedId });

  const refundId = await requireCheckout(t, event.slug, "refund@example.com");
  vi.advanceTimersByTime(1_000);
  await requireCheckout(t, event.slug, "pending@example.com");
  vi.advanceTimersByTime(1_000);

  const paidId = await requireCheckout(t, event.slug, "paid@example.com", {
    stripeSessionId: "cs_paid",
  });

  await t.run(async (ctx) => {
    await ctx.db.patch("checkoutSessions", refundId, {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "failed", at: Date.now() } },
    });
  });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_paid",
    checkoutId: paidId,
    status: "needs_response",
    amountCents: 2_500,
  });

  return seeded;
}

function emailsAndStates(page: { attendeeEmail: string; state: string }[]) {
  return page.map(({ attendeeEmail, state }) => `${attendeeEmail} ${state}`);
}

const FIRST_PAGE = { numItems: 50, cursor: null };

test("revenue sums what completed checkouts paid", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await checkout(t, event.slug, "full@example.com", { stripeSessionId: "cs_full" });
  await checkout(t, event.slug, "half@example.com", {
    discountCode: "HALF",
    stripeSessionId: "cs_half",
  });
  await checkout(t, event.slug, "free@example.com", { discountCode: "FREE" });
  await checkout(t, event.slug, "pending@example.com");

  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId: event._id })).toEqual({
    paidCents: 3_750,
    capped: false,
  });
});

test("a helper cannot read an event's revenue", async () => {
  const { event, asHelper } = await seedPaidEvent();

  await expect(
    asHelper.query(api.payments.revenueForEvent, { eventId: event._id }),
  ).rejects.toThrow("You do not have permission to perform this action");
});

test("the participants export carries the amount kept and the discount code used", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await checkout(t, event.slug, "half@example.com", {
    discountCode: "HALF",
    stripeSessionId: "cs_half",
  });
  await checkout(t, event.slug, "free@example.com", { discountCode: "FREE" });
  await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "added@example.com" });

    const half = await ctx.db
      .query("discountCodes")
      .withIndex("by_event_and_code", (q) => q.eq("eventId", event._id).eq("code", "HALF"))
      .unique();

    if (!half) throw new Error("Expected the HALF Discount Code");

    await ctx.db.patch("discountCodes", half._id, { code: "RENAMED" });
  });

  const { page } = await asAdmin.query(api.registrations.exportPage, {
    eventId: event._id,
    paginationOpts: { numItems: 10, cursor: null },
  });

  expect(
    page.map(({ attendeeEmail, amountKeptCents, discountCode }) => ({
      attendeeEmail,
      amountKeptCents,
      discountCode,
    })),
  ).toEqual([
    { attendeeEmail: "half@example.com", amountKeptCents: 1_250, discountCode: "HALF" },
    { attendeeEmail: "free@example.com", amountKeptCents: 0, discountCode: "FREE" },
    { attendeeEmail: "added@example.com", amountKeptCents: null, discountCode: null },
  ]);
});

test("the payments ledger lists, filters, searches and exports checkouts with their state", async () => {
  const { event, asAdmin } = await seedLedger();

  const { page } = await asAdmin.query(api.payments.listPage, {
    eventId: event._id,
    order: "desc",
    paginationOpts: FIRST_PAGE,
  });

  expect
    .soft(emailsAndStates(page))
    .toEqual([
      "paid@example.com completed",
      "pending@example.com pending",
      "refund@example.com refund-failed",
      "lapsed@example.com expired",
    ]);
  expect.soft(page[0]).toMatchObject({ amountCents: 2_500, disputeStatus: "needs_response" });

  const filterCases = [
    ["pending", ["pending@example.com pending"]],
    ["completed", ["paid@example.com completed"]],
    ["expired", ["lapsed@example.com expired"]],
    ["refunding", []],
    ["refunded", []],
    ["refund-failed", ["refund@example.com refund-failed"]],
    ["disputed", ["paid@example.com completed"]],
  ] as const;

  const pagesByFilter = Object.fromEntries(
    await Promise.all(
      filterCases.map(async ([filter]) => {
        const filtered = await asAdmin.query(api.payments.listPage, {
          eventId: event._id,
          filter,
          order: "desc",
          paginationOpts: FIRST_PAGE,
        });

        return [filter, emailsAndStates(filtered.page)] as const;
      }),
    ),
  );

  expect.soft(pagesByFilter).toEqual(Object.fromEntries(filterCases));

  const searched = await asAdmin.query(api.payments.searchPage, {
    eventId: event._id,
    term: "lapsed",
    paginationOpts: FIRST_PAGE,
  });

  expect.soft(emailsAndStates(searched.page)).toEqual(["lapsed@example.com expired"]);

  const exported = await asAdmin.query(api.payments.exportPage, {
    eventId: event._id,
    filter: "completed",
    paginationOpts: FIRST_PAGE,
  });

  expect(emailsAndStates(exported.page)).toEqual(["paid@example.com completed"]);
});

test("a helper cannot read the payments ledger", async () => {
  const { event, asHelper } = await seedPaidEvent();

  await expect(
    asHelper.query(api.payments.listPage, {
      eventId: event._id,
      order: "desc",
      paginationOpts: FIRST_PAGE,
    }),
  ).rejects.toThrow("You do not have permission to perform this action");
});

test("the disputed filter lists each disputed checkout once in checkout order", async () => {
  const { t, event, asAdmin } = await seedLedger();

  const pending = await t.run(
    async (ctx) =>
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_status", (q) => q.eq("eventId", event._id).eq("status", "pending"))
        .unique(),
  );

  if (!pending) throw new Error("Expected a pending Checkout");

  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_pending",
    checkoutId: pending._id,
    status: "under_review",
    amountCents: 2_500,
  });

  const paid = await t.run(
    async (ctx) =>
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_status", (q) =>
          q.eq("eventId", event._id).eq("status", "completed"),
        )
        .unique(),
  );

  if (!paid) throw new Error("Expected a completed Checkout");

  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_paid_again",
    checkoutId: paid._id,
    status: "needs_response",
    amountCents: 2_500,
  });

  for (const order of ["desc", "asc"] as const) {
    const { page } = await asAdmin.query(api.payments.listPage, {
      eventId: event._id,
      filter: "disputed",
      order,
      paginationOpts: FIRST_PAGE,
    });

    const expected = ["paid@example.com completed", "pending@example.com pending"];

    expect(emailsAndStates(page)).toEqual(order === "desc" ? expected : expected.toReversed());
  }
});

test("each refund filter reads only its refund outcome", async () => {
  const { t, event, asAdmin } = await seedLedger();

  for (const email of ["refunding-1@example.com", "refunding-2@example.com"]) {
    vi.advanceTimersByTime(1_000);
    const checkoutId = await requireCheckout(t, event.slug, email);

    await t.run(async (ctx) => {
      await ctx.db.patch("checkoutSessions", checkoutId, {
        status: "refunded",
        detail: { kind: "refunded", refund: { kind: "pending" } },
      });
    });
  }

  vi.advanceTimersByTime(1_000);
  const settledId = await requireCheckout(t, event.slug, "settled@example.com");

  await t.run(async (ctx) => {
    await ctx.db.patch("checkoutSessions", settledId, {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "succeeded", at: Date.now() } },
    });
  });

  const { page, isDone } = await asAdmin.query(api.payments.listPage, {
    eventId: event._id,
    filter: "refund-failed",
    order: "desc",
    paginationOpts: { numItems: 1, cursor: null },
  });

  expect(emailsAndStates(page)).toEqual(["refund@example.com refund-failed"]);
  expect(isDone).toBe(true);

  const refunding = await asAdmin.query(api.payments.listPage, {
    eventId: event._id,
    filter: "refunding",
    order: "desc",
    paginationOpts: FIRST_PAGE,
  });

  expect(emailsAndStates(refunding.page)).toEqual([
    "refunding-2@example.com refunding",
    "refunding-1@example.com refunding",
  ]);

  const refunded = await asAdmin.query(api.payments.listPage, {
    eventId: event._id,
    filter: "refunded",
    order: "desc",
    paginationOpts: FIRST_PAGE,
  });

  expect(emailsAndStates(refunded.page)).toEqual(["settled@example.com refunded"]);
});

test("an open payment dispute outranks a newer won one on the same checkout", async () => {
  const { t, event, asAdmin } = await seedLedger();

  const paid = await t.run(
    async (ctx) =>
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_status", (q) =>
          q.eq("eventId", event._id).eq("status", "completed"),
        )
        .unique(),
  );

  if (!paid) throw new Error("Expected a completed Checkout");

  vi.advanceTimersByTime(1_000);
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_partial_won",
    checkoutId: paid._id,
    status: "won",
    amountCents: 500,
  });

  const { page } = await asAdmin.query(api.payments.listPage, {
    eventId: event._id,
    filter: "disputed",
    order: "desc",
    paginationOpts: FIRST_PAGE,
  });

  expect(page[0]).toMatchObject({
    attendeeEmail: "paid@example.com",
    disputeStatus: "needs_response",
  });
});

test("the dispute badge follows the most recently updated dispute within a status", async () => {
  const { t, event, asAdmin } = await seedLedger();

  const paid = await t.run(
    async (ctx) =>
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_status", (q) =>
          q.eq("eventId", event._id).eq("status", "completed"),
        )
        .unique(),
  );

  if (!paid) throw new Error("Expected a completed Checkout");

  for (const [stripeDisputeId, status] of [
    ["dp_older_review", "under_review"],
    ["dp_newer_response", "needs_response"],
    ["dp_paid", "under_review"],
  ] as const) {
    vi.advanceTimersByTime(1_000);
    await t.mutation(internal.checkouts.disputes.recordDispute, {
      stripeDisputeId,
      checkoutId: paid._id,
      status,
      amountCents: 500,
    });
  }

  const { page } = await asAdmin.query(api.payments.listPage, {
    eventId: event._id,
    filter: "disputed",
    order: "desc",
    paginationOpts: FIRST_PAGE,
  });

  expect(page[0]).toMatchObject({
    attendeeEmail: "paid@example.com",
    disputeStatus: "under_review",
  });
});

async function storedRevenue(t: TestConvexApp, eventId: Id<"events">) {
  return await t.run(async (ctx) => {
    const row = await ctx.db
      .query("eventRevenue")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();

    return row ? row.paidCents : "no row";
  });
}

test("the revenue total counts each payment once and leaves out overflow refunds and lost disputes", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { allowMultipleRegistrationsPerEmail: false });
  });

  await checkout(t, event.slug, "free@example.com", { discountCode: "FREE" });
  expect(await storedRevenue(t, event._id)).toBe(0);

  const paidId = await requireCheckout(t, event.slug, "paid@example.com", {
    stripeSessionId: "cs_paid",
  });

  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_paid" });
  expect(await storedRevenue(t, event._id)).toBe(2_500);

  const lateId = await requireCheckout(t, event.slug, "late@example.com");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: lateId,
    stripeSessionId: "cs_late",
  });
  vi.advanceTimersByTime(CHECKOUT_TTL_MS + 1);
  await t.mutation(internal.checkouts.lifecycle.releaseIfLapsed, { checkoutId: lateId });
  expect(await storedRevenue(t, event._id)).toBe(2_500);

  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_late" });
  expect(await storedRevenue(t, event._id)).toBe(5_000);

  const overflowId = await requireCheckout(t, event.slug, "twice@example.com");
  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS + 1);
  await checkout(t, event.slug, "twice@example.com", { stripeSessionId: "cs_twice" });
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: overflowId,
    stripeSessionId: "cs_overflow",
  });
  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_overflow" });
  await t.mutation(internal.checkouts.lifecycle.markRefunded, { checkoutId: overflowId });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_paid",
    checkoutId: paidId,
    status: "lost",
    amountCents: 2_500,
  });

  expect(await t.run((ctx) => ctx.db.get("checkoutSessions", overflowId))).toMatchObject({
    status: "refunded",
  });
  expect(await storedRevenue(t, event._id)).toBe(5_000);
  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId: event._id })).toEqual({
    paidCents: 5_000,
    capped: false,
  });
});

/** Reads an Event's revenue from its stored total, then again from a scan of its Checkouts. */
async function revenueFromTotalAndScan(
  t: TestConvexApp,
  asAdmin: Pick<TestConvexApp, "query">,
  eventId: Id<"events">,
) {
  const stored = await storedRevenue(t, eventId);

  if (stored === "no row") throw new Error("Expected a stored revenue total");

  await t.run(async (ctx) => {
    await deleteEventRevenue(ctx, eventId);
  });
  const scanned = await asAdmin.query(api.payments.revenueForEvent, { eventId });
  await t.run(async (ctx) => {
    await ctx.db.insert("eventRevenue", { eventId, paidCents: stored });
  });

  return { stored, scanned: scanned.paidCents };
}

test("only a lost dispute comes off the revenue, once, and winning an appeal puts it back", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  const checkoutId = await requireCheckout(t, event.slug, "paid@example.com", {
    stripeSessionId: "cs_paid",
  });

  for (const [stripeDisputeId, status, amountCents, expected] of [
    ["dp_first", "needs_response", 1_000, 2_500],
    ["dp_first", "lost", 1_000, 1_500],
    ["dp_first", "lost", 1_000, 1_500],
    ["dp_first", "under_review", 1_000, 1_500],
    ["dp_second", "won", 700, 1_500],
    ["dp_third", "lost", 700, 800],
    ["dp_first", "appeal_under_review", 1_000, 1_800],
    ["dp_first", "lost", 1_000, 800],
    ["dp_first", "won", 1_000, 1_800],
    ["dp_first", "lost", 1_000, 1_800],
    ["dp_fourth", "lost", 9_000, 0],
  ] as const) {
    await t.mutation(internal.checkouts.disputes.recordDispute, {
      stripeDisputeId,
      checkoutId,
      status,
      amountCents,
    });

    expect(
      await revenueFromTotalAndScan(t, asAdmin, event._id),
      `${stripeDisputeId} ${status}`,
    ).toEqual({ stored: expected, scanned: expected });
  }
});

test("a dispute lost before its payment completes, or matched to it later, comes off the revenue", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();
  const earlyId = await requireCheckout(t, event.slug, "early@example.com");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: earlyId,
    stripeSessionId: "cs_early",
  });
  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_early",
    checkoutId: earlyId,
    status: "lost",
    amountCents: 1_000,
  });
  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_early" });
  expect(await revenueFromTotalAndScan(t, asAdmin, event._id)).toEqual({
    stored: 1_500,
    scanned: 1_500,
  });

  const unmatched = {
    stripeDisputeId: "dp_unmatched",
    status: "lost" as const,
    amountCents: 2_500,
  };

  const matchedId = await requireCheckout(t, event.slug, "matched@example.com", {
    stripeSessionId: "cs_matched",
  });

  await t.mutation(internal.checkouts.disputes.recordDispute, { ...unmatched, checkoutId: null });
  expect(await storedRevenue(t, event._id)).toBe(4_000);

  await t.mutation(internal.checkouts.disputes.recordDispute, {
    ...unmatched,
    checkoutId: matchedId,
  });
  expect(await revenueFromTotalAndScan(t, asAdmin, event._id)).toEqual({
    stored: 1_500,
    scanned: 1_500,
  });
});

test("the participants export leaves out what a lost dispute took back", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  const checkoutId = await requireCheckout(t, event.slug, "paid@example.com", {
    stripeSessionId: "cs_paid",
  });

  await t.mutation(internal.checkouts.disputes.recordDispute, {
    stripeDisputeId: "dp_paid",
    checkoutId,
    status: "lost",
    amountCents: 1_000,
  });

  const { page } = await asAdmin.query(api.registrations.exportPage, {
    eventId: event._id,
    paginationOpts: { numItems: 10, cursor: null },
  });

  expect(itemAt(page, 0).amountKeptCents).toBe(1_500);
});

async function insertUncountedPayments(
  t: TestConvexApp,
  event: Doc<"events">,
  count: number,
  searchText = "uncounted",
) {
  await t.run(async (ctx) => {
    const { registration } = await insertRegistration(ctx, {
      event,
      email: "uncounted@example.com",
    });

    for (let index = 0; index < count; index += 1) {
      await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: "Uncounted Participant",
        attendeeEmail: "uncounted@example.com",
        searchText,
        fieldValues: {},
        amountCents: 1_000,
        status: "completed",
        detail: {
          kind: "completed",
          registrationId: registration._id,
          completedAt: Date.now(),
          ticketHandoffOpen: false,
        },
        submissionKey: nextSubmissionKey(),
        stripeExpiresAt: 0,
        expiresAt: 0,
        updatedAt: Date.now(),
      });
    }
  });
}

test("the next completion on an event with uncounted payments stores a total that includes them", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await insertUncountedPayments(t, event, 2_001);

  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId: event._id })).toEqual({
    paidCents: 2_000_000,
    capped: true,
  });

  await checkout(t, event.slug, "first@example.com", { stripeSessionId: "cs_first" });
  await checkout(t, event.slug, "second@example.com", { stripeSessionId: "cs_second" });

  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId: event._id })).toEqual({
    paidCents: 2_001_000 + 5_000,
    capped: false,
  });
});

test("an event with more uncounted payments than one read covers stores no partial total", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await insertUncountedPayments(t, event, 12, "x".repeat(900_000));

  await checkout(t, event.slug, "first@example.com", { stripeSessionId: "cs_first" });
  await checkout(t, event.slug, "second@example.com", { stripeSessionId: "cs_second" });

  expect(await storedRevenue(t, event._id)).toBeNull();
  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId: event._id })).toMatchObject({
    capped: true,
  });
});

test("a payment that already read a lot completes, and the next one starts the total", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  const lateId = await requireCheckout(t, event.slug, "late@example.com");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: lateId,
    stripeSessionId: "cs_late",
  });
  vi.advanceTimersByTime(CHECKOUT_TTL_MS + 1);
  await t.mutation(internal.checkouts.lifecycle.releaseIfLapsed, { checkoutId: lateId });

  await insertUncountedPayments(t, event, 9, "x".repeat(900_000));
  await t.run(async (ctx) => {
    for (let index = 0; index < 5; index += 1) {
      await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: "Lapsed Participant",
        attendeeEmail: "lapsed@example.com",
        searchText: "x".repeat(900_000),
        fieldValues: {},
        amountCents: 2_500,
        status: "pending",
        detail: { kind: "pending", seatHeld: true, discountReserved: false },
        submissionKey: nextSubmissionKey(),
        stripeExpiresAt: 0,
        expiresAt: 0,
        updatedAt: 0,
      });
    }

    const { registeredCount } = await readRegistrationCounts(ctx, event._id);
    await ctx.db.patch("events", event._id, { capacity: registeredCount + 5 });
    await addRegistrationCounts(ctx, event._id, { heldCount: 5 });
  });

  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_late" }),
  ).toMatchObject({ kind: "registered" });
  expect(await storedRevenue(t, event._id)).toBe("no row");

  await checkout(t, event.slug, "next@example.com", { stripeSessionId: "cs_next" });

  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId: event._id })).toEqual({
    paidCents: 9_000 + 5_000,
    capped: false,
  });
});

test("new and duplicated events start with a stored total of zero and a deleted event leaves none", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await checkout(t, event.slug, "paid@example.com", { stripeSessionId: "cs_paid" });

  const duplicateId = await asAdmin.mutation(api.events.edit.duplicate, {
    eventId: event._id,
    name: "Copy",
  });

  expect(await storedRevenue(t, duplicateId)).toBe(0);

  const createdId = await asAdmin.mutation(api.events.edit.create, { name: "New" });

  expect(await storedRevenue(t, createdId)).toBe(0);

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  expect(await storedRevenue(t, event._id)).toBe("no row");
});
