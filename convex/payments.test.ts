/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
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

test("the participants export carries the amount paid and the discount code used", async () => {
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
    page.map(({ attendeeEmail, amountPaidCents, discountCode }) => ({
      attendeeEmail,
      amountPaidCents,
      discountCode,
    })),
  ).toEqual([
    { attendeeEmail: "half@example.com", amountPaidCents: 1_250, discountCode: "HALF" },
    { attendeeEmail: "free@example.com", amountPaidCents: 0, discountCode: "FREE" },
    { attendeeEmail: "added@example.com", amountPaidCents: null, discountCode: null },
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

async function revenueLedger(t: TestConvexApp, eventId: Id<"events">) {
  return await t.run(async (ctx) => {
    const row = await ctx.db
      .query("eventRevenue")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();

    let paidCents = 0;
    let countedCents = 0;

    const completed = ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "completed"));

    for await (const paid of completed) {
      paidCents += paid.amountCents;

      if (row?.countedThrough === undefined || paid._creationTime <= row.countedThrough) {
        countedCents += paid.amountCents;
      }
    }

    return { row, paidCents, countedCents };
  });
}

/** Checks the stored total against a scan of the counted range, and the query against a full scan. */
async function expectRevenueMatchesScan(
  t: TestConvexApp,
  asAdmin: ReturnType<TestConvexApp["withIdentity"]>,
  eventId: Id<"events">,
) {
  const { row, paidCents, countedCents } = await revenueLedger(t, eventId);

  expect(row?.paidCents ?? 0).toBe(row ? countedCents : 0);

  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId })).toEqual({
    paidCents,
    capped: false,
  });

  return paidCents;
}

async function expectFullyCounted(t: TestConvexApp, eventId: Id<"events">, paidCents: number) {
  const { row } = await revenueLedger(t, eventId);

  expect(row?.paidCents).toBe(paidCents);
  expect(row).not.toHaveProperty("countedThrough");
}

async function runScheduledFunctions(t: TestConvexApp) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

test("revenue counts a late payment once and leaves overflow refunds out", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();
  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { allowMultipleRegistrationsPerEmail: false });
  });

  await checkout(t, event.slug, "paid@example.com", { stripeSessionId: "cs_paid" });
  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_paid" });
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(2_500);

  const lateId = await requireCheckout(t, event.slug, "late@example.com");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: lateId,
    stripeSessionId: "cs_late",
  });
  vi.advanceTimersByTime(CHECKOUT_TTL_MS + 1);
  await t.mutation(internal.checkouts.lifecycle.releaseIfLapsed, { checkoutId: lateId });
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(2_500);

  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_late" });
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(5_000);

  const overflowId = await requireCheckout(t, event.slug, "twice@example.com");
  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS + 1);
  await checkout(t, event.slug, "twice@example.com", { stripeSessionId: "cs_twice" });
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(7_500);

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: overflowId,
    stripeSessionId: "cs_overflow",
  });
  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_overflow" });
  await t.mutation(internal.checkouts.lifecycle.markRefunded, { checkoutId: overflowId });

  expect(await t.run((ctx) => ctx.db.get("checkoutSessions", overflowId))).toMatchObject({
    status: "refunded",
  });
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(7_500);
});

function seededRandom(seed: number) {
  let state = seed;

  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;

    return state % below;
  };
}

test("revenue matches a scan of completed checkouts after every step of a mixed sequence", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();
  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { allowMultipleRegistrationsPerEmail: false });
  });

  const random = seededRandom(20_261_226);
  const emails = ["a", "b", "c", "d", "e", "f"].map((name) => `${name}@example.com`);
  const discountCodes = [undefined, "HALF", "FREE"];
  const sessions: { checkoutId: Id<"checkoutSessions">; stripeSessionId: string }[] = [];
  const attached = new Set<string>();
  const statusesSeen = new Set<string>();

  async function attach(session: (typeof sessions)[number]) {
    if (attached.has(session.stripeSessionId)) return;

    attached.add(session.stripeSessionId);
    await t.mutation(internal.checkouts.lifecycle.attachSession, session);
  }

  for (let step = 0; step < 120; step += 1) {
    const op = random(5);
    const known = sessions.length > 0 ? itemAt(sessions, random(sessions.length)) : null;

    if (op === 0 || !known) {
      const prepared = await prepareVerified(t, {
        eventSlug: event.slug,
        attendeeName: "Random Participant",
        attendeeEmail: itemAt(emails, random(emails.length)),
        answers: {},
        discountCode: discountCodes[random(discountCodes.length)],
        submissionKey: nextSubmissionKey(),
      }).catch(() => null);

      if (prepared?.kind === "paid") {
        const session = { checkoutId: prepared.checkoutId, stripeSessionId: `cs_${step}` };
        sessions.push(session);

        if (random(2) === 0) await attach(session);
      }
    } else if (op === 1 || op === 2) {
      await attach(known);
      await t.mutation(internal.checkouts.lifecycle.complete, {
        stripeSessionId: known.stripeSessionId,
      });
    } else if (op === 3) {
      vi.advanceTimersByTime(CHECKOUT_TTL_MS + 1);
      await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});
    } else {
      await t.mutation(
        random(2) === 0
          ? internal.checkouts.lifecycle.markRefunded
          : internal.checkouts.lifecycle.markRefundFailed,
        { checkoutId: known.checkoutId },
      );
    }

    await expectRevenueMatchesScan(t, asAdmin, event._id);

    const statuses = await t.run(async (ctx) =>
      (
        await ctx.db
          .query("checkoutSessions")
          .withIndex("by_event", (q) => q.eq("eventId", event._id))
          .take(200)
      ).map((row) => row.status),
    );

    for (const status of statuses) statusesSeen.add(status);
  }

  expect(statusesSeen).toEqual(new Set(["pending", "completed", "expired", "refunded"]));

  await runScheduledFunctions(t);

  await expectFullyCounted(t, event._id, await expectRevenueMatchesScan(t, asAdmin, event._id));
});

async function insertLegacyPayments(
  t: TestConvexApp,
  event: Doc<"events">,
  count: number,
  amountCents: (index: number) => number,
) {
  return await t.run(async (ctx) => {
    let paidCents = 0;

    for (let index = 0; index < count; index += 1) {
      const email = `legacy-${nextSubmissionKey()}@example.com`;
      const { registration } = await insertRegistration(ctx, { event, email });

      paidCents += amountCents(index);
      await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: "Legacy Participant",
        attendeeEmail: email,
        searchText: email,
        fieldValues: {},
        amountCents: amountCents(index),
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

    return paidCents;
  });
}

function legacyAmount(index: number) {
  return 1_000 + (index % 7) * 125;
}

async function revenueRows(t: TestConvexApp) {
  return await t.run(async (ctx) => await ctx.db.query("eventRevenue").take(10));
}

test("the sweep counts payments that predate the revenue total a page at a time while checkouts complete", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  const firstLegacyCents = await insertLegacyPayments(t, event, 500, legacyAmount);
  const earlyId = await requireCheckout(t, event.slug, "early@example.com");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: earlyId,
    stripeSessionId: "cs_early",
  });

  const legacyCents =
    firstLegacyCents + (await insertLegacyPayments(t, event, 2_000, legacyAmount));

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS + 1);

  const lateId = await requireCheckout(t, event.slug, "late@example.com");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: lateId,
    stripeSessionId: "cs_late",
  });

  const uncounted = await asAdmin.query(api.payments.revenueForEvent, { eventId: event._id });

  expect(uncounted.capped).toBe(true);
  expect(uncounted.paidCents).toBeLessThan(legacyCents);

  await t.mutation(internal.checkouts.revenue.sweepUncountedEvents, {});
  expect(await revenueRows(t)).toEqual([
    expect.objectContaining({ eventId: event._id, paidCents: 0, countedThrough: 0 }),
  ]);

  vi.runOnlyPendingTimers();
  await t.finishInProgressScheduledFunctions();

  const { row } = await revenueLedger(t, event._id);

  expect(row?.countedThrough).toBeGreaterThan(0);
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(legacyCents);

  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_early" });
  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_late" });

  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(legacyCents + 5_000);

  await runScheduledFunctions(t);

  await expectFullyCounted(t, event._id, legacyCents + 5_000);
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(legacyCents + 5_000);

  await t.mutation(internal.checkouts.revenue.sweepUncountedEvents, {});
  await runScheduledFunctions(t);

  expect(await revenueRows(t)).toHaveLength(1);
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(legacyCents + 5_000);
});

test("the first completion on an event without a revenue total starts its count, including earlier payments", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();
  const legacyCents = await insertLegacyPayments(t, event, 30, () => 1_800);

  await checkout(t, event.slug, "first@example.com", { stripeSessionId: "cs_first" });

  expect((await revenueLedger(t, event._id)).row).toMatchObject({ countedThrough: 0 });
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(legacyCents + 2_500);

  await runScheduledFunctions(t);

  await expectFullyCounted(t, event._id, legacyCents + 2_500);
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(legacyCents + 2_500);
});

test("a free registration starts the count of a free event", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await checkout(t, event.slug, "free@example.com", { discountCode: "FREE" });
  await runScheduledFunctions(t);

  await expectFullyCounted(t, event._id, 0);
  expect(await expectRevenueMatchesScan(t, asAdmin, event._id)).toBe(0);
});

test("a duplicated event starts with no revenue and a deleted event leaves no revenue row", async () => {
  const { t, event, asAdmin } = await seedPaidEvent();

  await checkout(t, event.slug, "paid@example.com", { stripeSessionId: "cs_paid" });

  const duplicateId = await asAdmin.mutation(api.events.edit.duplicate, {
    eventId: event._id,
    name: "Copy",
  });

  expect(await asAdmin.query(api.payments.revenueForEvent, { eventId: duplicateId })).toEqual({
    paidCents: 0,
    capped: false,
  });

  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });
  await runScheduledFunctions(t);

  expect(await revenueRows(t)).toEqual([]);
});
