/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { MAX_PENDING_CHECKOUTS_PER_EMAIL } from "@/convex/lib/capacity";
import { eventCapacitySchema } from "@/shared/events";
import { CHECKOUT_ATTEMPTS_READ_LIMIT, MAX_EVENT_CAPACITY } from "@/shared/limits";
import schema from "@/convex/schema";
import type { CompletionOutcome } from "@/convex/checkouts/lifecycle";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  insertRegistration,
  nextSubmissionKey,
  registerVerified,
  prepareVerified,
} from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

function accessTokenOf(outcome: CompletionOutcome): string | undefined {
  return outcome.kind === "registered" ? outcome.accessToken : undefined;
}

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

async function setUpEvent(
  args: {
    ticketPriceCents?: number;
    capacity?: number;
    allowMultipleRegistrationsPerEmail?: boolean;
  } = {},
) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: args.ticketPriceCents ?? 0,
      capacity: args.capacity ?? 0,
      allowMultipleRegistrationsPerEmail: args.allowMultipleRegistrationsPerEmail,
    });
  });

  return { t, event };
}

function prepare(
  t: TestConvexApp,
  eventSlug: string,
  email: string,
  submissionKey = nextSubmissionKey(),
  attendeeName = "Ana Ngata",
) {
  return prepareVerified(t, {
    eventSlug,
    attendeeName,
    attendeeEmail: email,
    answers: {},
    submissionKey,
  });
}

async function insertPendingCheckout(
  ctx: MutationCtx,
  event: Doc<"events">,
  args: {
    stripeSessionId: string;
    email?: string;
    seatHeld?: boolean;
    discountCodeId?: Id<"discountCodes">;
  },
): Promise<Doc<"checkoutSessions">> {
  const now = Date.now();
  const discountCodeId = args.discountCodeId;

  const discount = discountCodeId
    ? { codeId: discountCodeId, code: "SAVE", amountCents: 0 }
    : undefined;

  const id = await ctx.db.insert("checkoutSessions", {
    eventId: event._id,
    attendeeName: "Overflow Participant",
    attendeeEmail: args.email ?? "overflow@example.com",
    fieldValues: {},
    discount,
    amountCents: 2_500,
    searchText: "",
    status: "pending",
    detail: {
      kind: "pending",
      seatHeld: args.seatHeld ?? false,
      discountReserved: discountCodeId !== undefined,
    },
    stripeSessionId: args.stripeSessionId,
    submissionKey: nextSubmissionKey(),
    stripeExpiresAt: Math.floor((now + 60_000) / 1_000),
    expiresAt: now + 60_000,
    updatedAt: now,
  });

  const checkout = await ctx.db.get("checkoutSessions", id);

  if (!checkout) throw new Error("Fixture checkout not inserted");

  return checkout;
}

async function pendingRefundJobs(t: TestConvexApp) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending" && job.name.includes("refundOverflowPayment"),
    ),
  );
}

function paidCheckoutId(result: Awaited<ReturnType<typeof prepare>>): Id<"checkoutSessions"> {
  if (result.kind !== "paid") throw new Error("Expected a paid checkout");

  return result.checkoutId;
}

test("free registration fills capacity, and deleting a Registration frees a seat", async () => {
  const { t, event } = await setUpEvent({ capacity: 1 });

  const first = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
  });

  await expect(
    registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Bea Wilson",
      attendeeEmail: "bea@example.com",
      answers: {},
    }),
  ).rejects.toThrow("This event is full");

  const admin = await t.run(async (ctx) => await insertAdmin(ctx, event.orgId));

  await t
    .withIdentity({ subject: admin.user.subject })
    .mutation(api.registrations.remove, { registrationId: first.registrationId });

  const afterDelete = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Bea Wilson",
    attendeeEmail: "bea@example.com",
    answers: {},
  });

  expect(afterDelete.accessToken).toBeTruthy();
});

test("capacity 0 accepts any number of Registrations", async () => {
  const { t, event } = await setUpEvent({ capacity: 0 });

  for (const email of ["ana@example.com", "bea@example.com", "cam@example.com"]) {
    const registered = await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Participant",
      attendeeEmail: email,
      answers: {},
    });

    expect(registered.accessToken).toBeTruthy();
  }
});

test("eventCapacitySchema accepts 0 and whole numbers up to the bound", () => {
  for (const valid of [0, 1, MAX_EVENT_CAPACITY]) {
    expect(eventCapacitySchema.parse(valid)).toBe(valid);
  }

  for (const invalid of [-1, -1.5, 1.5, MAX_EVENT_CAPACITY + 1, 1e20]) {
    const issues = eventCapacitySchema.safeParse(invalid).error?.issues ?? [];

    expect(issues.map((issue) => issue.message)).toEqual([
      expect.stringContaining("Capacity must be 0 (unlimited)"),
    ]);
  }
});

test("update refuses a capacity below the people already registered or checking out", async () => {
  const { t, event } = await setUpEvent({ capacity: 5, allowMultipleRegistrationsPerEmail: true });

  const admin = await t.run(async (ctx) => {
    const created = await insertAdmin(ctx, event.orgId);

    for (let index = 0; index < 3; index += 1) {
      await insertRegistration(ctx, { event, email: `person${index}@example.com` });
    }

    return created;
  });

  await expect(
    t.withIdentity({ subject: admin.user.subject }).mutation(api.events.edit.update, {
      eventId: event._id,
      capacity: 2,
    }),
  ).rejects.toThrow("Capacity can't be lower than the 3 people already registered or checking out");

  await t.withIdentity({ subject: admin.user.subject }).mutation(api.events.edit.update, {
    eventId: event._id,
    capacity: 3,
  });

  const updated = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(updated?.capacity).toBe(3);
});

test("a paid checkout holds a seat, expiry frees it, and completion converts it", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const prepared = await prepare(t, event.slug, "ana@example.com");
  expect(prepared.kind).toBe("paid");

  const held = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(held?.heldCount).toBe(1);

  await expect(prepare(t, event.slug, "bea@example.com")).rejects.toThrow("This event is full");

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const released = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(released?.heldCount).toBe(0);

  const second = await prepare(t, event.slug, "bea@example.com");

  if (second.kind !== "paid") throw new Error("Expected a paid checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: second.checkoutId,
    stripeSessionId: "cs_capacity_paid",
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_capacity_paid",
  });

  expect(accessTokenOf(completed)).toBeTruthy();

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    checkout: await ctx.db.get("checkoutSessions", second.checkoutId),
    registrations: await ctx.db.query("registrations").collect(),
  }));

  expect(state.event?.registeredCount).toBe(1);
  expect(state.event?.heldCount).toBe(0);
  expect(state.checkout?.status).toBe("completed");
  expect(state.registrations).toHaveLength(1);
});

test("completion without a hold registers when a seat is free", async () => {
  const { t, event } = await setUpEvent({ capacity: 2, ticketPriceCents: 2_500 });

  await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "seat@example.com" });
    await insertPendingCheckout(ctx, event, { stripeSessionId: "cs_free_seat" });
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_free_seat",
  });

  expect(accessTokenOf(completed)).toBeTruthy();

  const eventAfter = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(eventAfter?.registeredCount).toBe(2);
});

test("completion without a hold refunds an overflow payment instead of overselling", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const checkoutId = await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "seat@example.com" });
    const checkout = await insertPendingCheckout(ctx, event, { stripeSessionId: "cs_overflow" });

    return checkout._id;
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_overflow",
  });

  expect(completed).toEqual({ kind: "refunded" });

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
    registrations: await ctx.db.query("registrations").collect(),
    scheduled: (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending",
    ),
  }));

  expect(state.checkout?.status).toBe("refunded");
  expect(state.registrations).toHaveLength(1);
  expect(state.event?.registeredCount).toBe(1);
  expect(state.scheduled.some((job) => job.name.includes("refundOverflowPayment"))).toBe(true);

  const replay = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_overflow",
  });

  expect(replay).toEqual({ kind: "refunded" });
  expect(await pendingRefundJobs(t)).toHaveLength(1);
});

test("a superseding resubmission does not double-hold or block on its own hold", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });
  const submissionKey = nextSubmissionKey();

  const first = await prepare(t, event.slug, "ana@example.com", submissionKey);
  expect(first.kind).toBe("paid");

  const second = await prepare(t, event.slug, "ana@example.com", submissionKey, "Ana N. Ngata");
  expect(second.kind).toBe("paid");

  const held = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(held?.heldCount).toBe(1);

  await expect(prepare(t, event.slug, "bea@example.com")).rejects.toThrow("This event is full");
});

test("lapsed holds are reclaimed before declaring the Event full", async () => {
  const { t, event } = await setUpEvent({ capacity: 1 });

  const checkoutId = await t.run(async (ctx) => {
    const now = Date.now();

    const id = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Lapsed Participant",
      attendeeEmail: "lapsed@example.com",
      fieldValues: {},
      amountCents: 2_500,
      searchText: "",
      status: "pending",
      detail: { kind: "pending", seatHeld: true, discountReserved: false },
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor((now - 60_000) / 1_000),
      expiresAt: now - 60_000,
      updatedAt: now - 60_000,
    });

    await ctx.db.patch("events", event._id, { heldCount: 1, updatedAt: now });

    return id;
  });

  const registered = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
  });

  expect(registered.accessToken).toBeTruthy();

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
  }));

  expect(state.event?.heldCount).toBe(0);
  expect(state.checkout?.status).toBe("expired");
});

test("importBatch stops at capacity and reports the rest as full", async () => {
  const { t, event } = await setUpEvent({ capacity: 2 });

  const admin = await t.run(async (ctx) => await insertAdmin(ctx, event.orgId));

  const result = await t
    .withIdentity({ subject: admin.user.subject })
    .mutation(api.registrations.importBatch, {
      eventId: event._id,
      sendConfirmationEmails: false,
      rows: ["ana", "bea", "cam"].map((name, index) => ({
        rowNumber: index + 2,
        attendeeName: name,
        attendeeEmail: `${name}@example.com`,
        answers: {},
      })),
    });

  expect(result.imported).toBe(2);
  expect(result.failed).toHaveLength(1);
  expect(result.failed[0]?.reason).toBe("Event is full");

  const after = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  expect(after?.registeredCount).toBe(2);
});

test("one email may keep at most MAX_PENDING_CHECKOUTS_PER_EMAIL live checkouts", async () => {
  const { t, event } = await setUpEvent({
    capacity: 0,
    ticketPriceCents: 2_500,
    allowMultipleRegistrationsPerEmail: true,
  });

  for (let index = 0; index < MAX_PENDING_CHECKOUTS_PER_EMAIL; index += 1) {
    const prepared = await prepare(t, event.slug, "parent@example.com");
    expect(prepared.kind).toBe("paid");
  }

  await expect(prepare(t, event.slug, "parent@example.com")).rejects.toThrow(
    `This email already has ${MAX_PENDING_CHECKOUTS_PER_EMAIL} checkouts in progress`,
  );
});

test("markProcessing keeps a hold through the sweep and lazy reclamation", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const checkoutId = paidCheckoutId(await prepare(t, event.slug, "ana@example.com"));

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId,
    stripeSessionId: "cs_async_processing",
  });
  await t.mutation(internal.checkouts.lifecycle.markProcessing, {
    stripeSessionId: "cs_async_processing",
  });

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const held = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
    event: await ctx.db.get("events", event._id),
  }));

  expect(held.checkout?.status).toBe("pending");
  expect(held.event?.heldCount).toBe(1);

  await expect(prepare(t, event.slug, "bea@example.com")).rejects.toThrow("This event is full");
});

test("a 100%-off discount cannot register past capacity", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "seat@example.com" });
    await insertDiscountCode(ctx, { event, code: "FREE", type: "percent", value: 100 });
  });

  await expect(
    prepareVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: {},
      discountCode: "FREE",
      submissionKey: nextSubmissionKey(),
    }),
  ).rejects.toThrow("This event is full");
});

test("a live hold cannot oversell an Event already filled by Registrations", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const checkoutId = await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "seat@example.com" });

    const checkout = await insertPendingCheckout(ctx, event, {
      stripeSessionId: "cs_live_hold",
      seatHeld: true,
    });

    await ctx.db.patch("events", event._id, { heldCount: 1, updatedAt: Date.now() });

    return checkout._id;
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_live_hold",
  });

  expect(completed).toEqual({ kind: "refunded" });

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
    registrations: await ctx.db.query("registrations").collect(),
  }));

  expect(state.checkout?.status).toBe("refunded");
  expect(state.registrations).toHaveLength(1);
  expect(state.event?.registeredCount).toBe(1);
  expect(state.event?.heldCount).toBe(0);
  expect(await pendingRefundJobs(t)).toHaveLength(1);
});

test("raising an unlimited Event to a limit leaves live unheld checkouts to compete", async () => {
  const { t, event } = await setUpEvent({ capacity: 0, ticketPriceCents: 2_500 });

  const anaCheckoutId = paidCheckoutId(await prepare(t, event.slug, "ana@example.com"));
  const beaCheckoutId = paidCheckoutId(await prepare(t, event.slug, "bea@example.com"));

  const admin = await t.run(async (ctx) => await insertAdmin(ctx, event.orgId));

  await t.withIdentity({ subject: admin.user.subject }).mutation(api.events.edit.update, {
    eventId: event._id,
    capacity: 1,
  });

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: anaCheckoutId,
    stripeSessionId: "cs_unlimited_ana",
  });
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: beaCheckoutId,
    stripeSessionId: "cs_unlimited_bea",
  });

  const first = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_unlimited_ana",
  });

  const second = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_unlimited_bea",
  });

  expect(accessTokenOf(first)).toBeTruthy();
  expect(second).toEqual({ kind: "refunded" });

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    registrations: await ctx.db.query("registrations").collect(),
  }));

  expect(state.event?.capacity).toBe(1);
  expect(state.event?.registeredCount).toBe(1);
  expect(state.registrations).toHaveLength(1);
});

test("a visitor's own Seat hold is not counted against their spots remaining", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });
  const submissionKey = nextSubmissionKey();

  const prepared = await prepare(t, event.slug, "ana@example.com", submissionKey);
  expect(prepared.kind).toBe("paid");

  const mine = await t.query(api.events.queries.getPublic, {
    eventSlug: event.slug,
    submissionKey,
  });

  expect(mine?.event.spotsRemaining).toBe(1);

  const anonymous = await t.query(api.events.queries.getPublic, { eventSlug: event.slug });
  expect(anonymous?.event.spotsRemaining).toBe(0);

  const otherSubmission = await t.query(api.events.queries.getPublic, {
    eventSlug: event.slug,
    submissionKey: nextSubmissionKey(),
  });

  expect(otherSubmission?.event.spotsRemaining).toBe(0);

  const invalidKey = await t.query(api.events.queries.getPublic, {
    eventSlug: event.slug,
    submissionKey: "not-a-submission-key",
  });

  expect(invalidKey?.event.spotsRemaining).toBe(0);
});

test("an old pile of attempts does not hide the submission's current Seat hold", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });
  const submissionKey = nextSubmissionKey();
  const now = Date.now();

  await t.run(async (ctx) => {
    for (let index = 0; index < CHECKOUT_ATTEMPTS_READ_LIMIT; index += 1) {
      await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: "Old Attempt",
        attendeeEmail: `old-${index}@example.com`,
        fieldValues: {},
        amountCents: 2_500,
        searchText: "",
        status: "expired",
        detail: { kind: "expired" },
        submissionKey,
        stripeExpiresAt: Math.floor((now - 60_000) / 1_000),
        expiresAt: now - 60_000,
        updatedAt: now - 60_000,
      });
    }
  });

  const prepared = await prepare(t, event.slug, "ana@example.com", submissionKey);
  expect(prepared.kind).toBe("paid");

  const mine = await t.query(api.events.queries.getPublic, {
    eventSlug: event.slug,
    submissionKey,
  });

  expect(mine?.event.spotsRemaining).toBe(1);
});

test("a lapsed hold is released at its expiry and frees the public spot", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const checkoutId = paidCheckoutId(await prepare(t, event.slug, "ana@example.com"));

  const before = await t.query(api.events.queries.getPublic, { eventSlug: event.slug });
  expect(before?.event.spotsRemaining).toBe(0);

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const released = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
  }));

  expect(released.event?.heldCount).toBe(0);
  expect(released.checkout?.status).toBe("expired");

  const after = await t.query(api.events.queries.getPublic, { eventSlug: event.slug });
  expect(after?.event.spotsRemaining).toBe(1);

  const page = await t.query(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: 10, cursor: null },
    today: 0,
  });

  expect(page.page.find((card) => card.slug === event.slug)?.spotsRemaining).toBe(1);
});

test("markProcessing moves the scheduled release past the async-payment window", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const checkoutId = paidCheckoutId(await prepare(t, event.slug, "ana@example.com"));

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId,
    stripeSessionId: "cs_async_release",
  });
  await t.mutation(internal.checkouts.lifecycle.markProcessing, {
    stripeSessionId: "cs_async_release",
  });

  vi.advanceTimersByTime(CHECKOUT_TTL_MS + 60_000);
  await t.finishInProgressScheduledFunctions();

  const held = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
    event: await ctx.db.get("events", event._id),
  }));

  expect(held.checkout?.status).toBe("pending");
  expect(held.event?.heldCount).toBe(1);

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const released = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
    event: await ctx.db.get("events", event._id),
  }));

  expect(released.checkout?.status).toBe("expired");
  expect(released.event?.heldCount).toBe(0);
});

test("a refund that could not complete is recorded and surfaced to Admins", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const { admin, checkoutId } = await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "seat@example.com" });

    const checkout = await insertPendingCheckout(ctx, event, {
      stripeSessionId: "cs_refund_failed",
    });

    return { admin: await insertAdmin(ctx, event.orgId), checkoutId: checkout._id };
  });

  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_refund_failed",
    stripePaymentIntentId: "pi_refund_failed",
  });
  await t.mutation(internal.checkouts.lifecycle.markRefundFailed, { checkoutId });

  const failed = await t.run(async (ctx) => await ctx.db.get("checkoutSessions", checkoutId));
  expect(failed?.status).toBe("refunded");
  expect(failed?.detail).toMatchObject({ kind: "refunded", refund: { kind: "failed" } });

  await expect(
    t.query(api.checkouts.lifecycle.refundFailuresForEvent, { eventId: event._id }),
  ).rejects.toThrow("You do not have access to this organisation");

  const refunds = await t
    .withIdentity({ subject: admin.user.subject })
    .query(api.checkouts.lifecycle.refundFailuresForEvent, { eventId: event._id });

  expect(refunds).toEqual({
    refunds: [
      {
        checkoutId,
        attendeeName: expect.any(String),
        attendeeEmail: expect.any(String),
        amountCents: 2_500,
        startedAt: expect.any(Number),
        stripeUrl: "https://dashboard.stripe.com/test/payments/pi_refund_failed",
      },
    ],
    capped: false,
  });
});

test("the refund-failure count ignores successful refunds and clears a later success", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const { admin, failedId, succeededId } = await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "seat@example.com" });

    const failed = await insertPendingCheckout(ctx, event, {
      stripeSessionId: "cs_refund_failed_row",
      email: "failed@example.com",
    });

    const succeeded = await insertPendingCheckout(ctx, event, {
      stripeSessionId: "cs_refund_succeeded_row",
      email: "succeeded@example.com",
    });

    return {
      admin: await insertAdmin(ctx, event.orgId),
      failedId: failed._id,
      succeededId: succeeded._id,
    };
  });

  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_refund_failed_row",
  });
  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_refund_succeeded_row",
  });
  await t.mutation(internal.checkouts.lifecycle.markRefundFailed, { checkoutId: failedId });
  await t.mutation(internal.checkouts.lifecycle.markRefunded, { checkoutId: succeededId });

  const refunds = await t
    .withIdentity({ subject: admin.user.subject })
    .query(api.checkouts.lifecycle.refundFailuresForEvent, { eventId: event._id });

  expect(refunds.refunds.map((refund) => refund.attendeeEmail)).toEqual(["failed@example.com"]);
  expect(refunds.refunds[0]?.stripeUrl).toBeNull();

  await t.mutation(internal.checkouts.lifecycle.markRefunded, { checkoutId: failedId });

  const cleared = await t.run(async (ctx) => await ctx.db.get("checkoutSessions", failedId));
  expect(cleared?.detail).toMatchObject({
    kind: "refunded",
    refund: { kind: "succeeded", at: expect.any(Number) },
  });

  const after = await t
    .withIdentity({ subject: admin.user.subject })
    .query(api.checkouts.lifecycle.refundFailuresForEvent, { eventId: event._id });

  expect(after).toEqual({ refunds: [], capped: false });
});

test("an overflow refund releases the Seat hold and the reserved Discount Code use", async () => {
  const { t, event } = await setUpEvent({ capacity: 1, ticketPriceCents: 2_500 });

  const { codeId, checkoutId } = await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, email: "seat@example.com" });

    const code = await insertDiscountCode(ctx, {
      event,
      code: "RESERVED",
      maxUses: 1,
      usedCount: 1,
    });

    const checkout = await insertPendingCheckout(ctx, event, {
      stripeSessionId: "cs_overflow_discount",
      seatHeld: true,
      discountCodeId: code._id,
    });

    await ctx.db.patch("events", event._id, { heldCount: 1, updatedAt: Date.now() });

    return { codeId: code._id, checkoutId: checkout._id };
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_overflow_discount",
  });

  expect(completed).toEqual({ kind: "refunded" });

  const state = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    checkout: await ctx.db.get("checkoutSessions", checkoutId),
    code: await ctx.db.get("discountCodes", codeId),
  }));

  expect(state.checkout?.status).toBe("refunded");
  expect(state.checkout?.detail).toEqual({ kind: "refunded", refund: { kind: "pending" } });
  expect(state.event?.heldCount).toBe(0);
  expect(state.code?.usedCount).toBe(0);
  expect(await pendingRefundJobs(t)).toHaveLength(1);
});
