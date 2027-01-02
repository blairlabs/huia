/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { DiscountCodeType } from "@/shared/discount-codes";
import { SESSION_ATTACH_LEASE_MS, TICKET_HANDOFF_WINDOW_MS } from "@/shared/limits";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import type { CompletionOutcome } from "@/convex/checkouts/lifecycle";
import { applyCheckoutEvent } from "@/convex/checkouts/transitions";
import {
  insertDiscountCode,
  insertAdmin,
  insertEvent,
  insertOrganization,
  nextSubmissionKey,
  prepareVerified,
  eventWithCounts,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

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

async function preparePaidCheckout(
  email: string,
  options: {
    allowMultipleRegistrationsPerEmail?: boolean;
    refundPolicyUrl?: string;
  } = {},
) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    if (options.refundPolicyUrl) {
      await ctx.db.patch("organizations", organization._id, {
        refundPolicyUrl: options.refundPolicyUrl,
      });
    }

    return await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
      allowMultipleRegistrationsPerEmail: options.allowMultipleRegistrationsPerEmail,
    });
  });

  const submissionKey = nextSubmissionKey();

  const prepared = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    submissionKey,
  });

  if (prepared.kind !== "paid") throw new Error("Expected a paid checkout");

  return { t, event, prepared, submissionKey };
}

function prepareForEvent(
  t: TestConvexApp,
  eventSlug: string,
  email: string,
  submissionKey = nextSubmissionKey(),
) {
  return prepareVerified(t, {
    eventSlug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    submissionKey,
  });
}

async function checkoutsForEmail(t: TestConvexApp, email: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.query("checkoutSessions").take(10)).filter(
      (checkout) => checkout.attendeeEmail === email,
    ),
  );
}

function attachingUntil(checkout: Doc<"checkoutSessions"> | null | undefined): number | undefined {
  return checkout?.detail.kind === "pending" ? checkout.detail.attachingUntil : undefined;
}

async function scheduledJobs(t: TestConvexApp, name: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").take(100)).filter(
      (job) => job.state.kind === "pending" && job.name.includes(name),
    ),
  );
}

test("a paid checkout carries the organisation refund policy link, or none when it sets none", async () => {
  const withPolicy = await preparePaidCheckout("ana@example.com", {
    refundPolicyUrl: "https://example.com/refunds",
  });

  const withoutPolicy = await preparePaidCheckout("ana@example.com");

  expect(withPolicy.prepared.refundPolicyUrl).toBe("https://example.com/refunds");
  expect(withoutPolicy.prepared.refundPolicyUrl).toBeNull();
});

test("a paid checkout completed twice registers once and stores the PaymentIntent", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_test_replayed",
  });

  const args = { stripeSessionId: "cs_test_replayed", stripePaymentIntentId: "pi_test_replayed" };
  const first = await t.mutation(internal.checkouts.lifecycle.complete, args);
  const replay = await t.mutation(internal.checkouts.lifecycle.complete, args);

  expect(accessTokenOf(first)).toBeTruthy();
  expect(replay).toEqual(first);

  const state = await t.run(async (ctx) => ({
    registrations: await ctx.db.query("registrations").collect(),
    tickets: await ctx.db.query("tickets").collect(),
    event: await eventWithCounts(ctx, event._id),
    checkout: await ctx.db.get("checkoutSessions", prepared.checkoutId),
  }));

  expect(state.registrations).toHaveLength(1);
  expect(itemAt(state.registrations, 0).attendeeEmail).toBe("ana@example.com");
  expect(state.tickets).toHaveLength(1);
  expect(itemAt(state.tickets, 0).accessToken).toBe(accessTokenOf(first));
  expect(state.event?.registeredCount).toBe(1);
  expect(state.checkout?.stripePaymentIntentId).toBe("pi_test_replayed");
});

test("the success page hands over the Ticket until the handoff window closes", async () => {
  const { t, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_test_handoff",
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_test_handoff",
  });

  const status = () =>
    t.query(api.checkouts.lifecycle.statusBySession, { stripeSessionId: "cs_test_handoff" });

  expect(await status()).toEqual({ status: "completed", accessToken: accessTokenOf(completed) });

  vi.advanceTimersByTime(TICKET_HANDOFF_WINDOW_MS + 1);
  await t.finishInProgressScheduledFunctions();

  expect(await status()).toEqual({ status: "completed" });
});

test("a competing attempt inside the attach lease is refused", async () => {
  const { t, event } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS - 1);

  await expect(prepareForEvent(t, event.slug, "ana@example.com")).rejects.toThrow(
    "Checkout refused: CheckoutInProgress",
  );

  const checkouts = await checkoutsForEmail(t, "ana@example.com");

  expect(checkouts).toHaveLength(1);
  expect(checkouts[0]?.status).toBe("pending");
  expect(attachingUntil(checkouts[0])).toBeGreaterThan(Date.now());
});

test("an attempt after the attach lease expires the old Checkout", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS + 1);

  const next = await prepareForEvent(t, event.slug, "ana@example.com");
  expect(next.kind).toBe("paid");

  const checkouts = await checkoutsForEmail(t, "ana@example.com");
  const old = checkouts.find((checkout) => checkout._id === prepared.checkoutId);
  const current = checkouts.find((checkout) => checkout._id !== prepared.checkoutId);

  expect(old?.status).toBe("expired");
  expect(current?.status).toBe("pending");
  expect(attachingUntil(current)).toBeGreaterThan(Date.now());
});

test("a session attached to a superseded Checkout reports superseded and expires it", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS + 1);
  await prepareForEvent(t, event.slug, "ana@example.com");

  const attached = await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_superseded",
  });

  expect(attached).toEqual({ superseded: true });

  const checkout = await t.run(
    async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId),
  );

  expect(checkout?.status).toBe("expired");
  expect(checkout?.stripeSessionId).toBe("cs_superseded");
  expect(attachingUntil(checkout)).toBeUndefined();

  const expiryJobs = await scheduledJobs(t, "expireSupersededSession");
  expect(expiryJobs).toHaveLength(1);
  expect(expiryJobs[0]?.args[0]).toMatchObject({ stripeSessionId: "cs_superseded" });
});

async function eventWithDiscount(type: DiscountCodeType, value?: number) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    const seeded = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });

    await insertDiscountCode(ctx, { event: seeded, code: "REDUCED", type, value });

    return seeded;
  });

  return { t, event };
}

function prepareDiscounted(t: TestConvexApp, eventSlug: string, discountCode = "REDUCED") {
  return prepareVerified(t, {
    eventSlug,
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
    discountCode,
    submissionKey: nextSubmissionKey(),
  });
}

test("a 100%-off discount completes the Registration without payment", async () => {
  const { t, event } = await eventWithDiscount("percent", 100);

  const prepared = await prepareDiscounted(t, event.slug);
  expect(prepared.kind).toBe("registered");

  const state = await t.run(async (ctx) => ({
    registrations: await ctx.db.query("registrations").collect(),
    tickets: await ctx.db.query("tickets").collect(),
    checkouts: await ctx.db.query("checkoutSessions").collect(),
    codes: await ctx.db.query("discountCodes").collect(),
  }));

  expect(state.registrations).toHaveLength(1);
  expect(state.tickets).toHaveLength(1);
  expect(state.checkouts).toHaveLength(1);
  expect(state.checkouts[0]?.status).toBe("completed");
  expect(state.checkouts[0]?.amountCents).toBe(0);
  expect(state.codes[0]?.usedCount).toBe(1);
});

test("a charge below the minimum becomes a free Registration", async () => {
  const { t, event } = await eventWithDiscount("amount", 2_470);

  const prepared = await prepareDiscounted(t, event.slug);
  expect(prepared.kind).toBe("registered");

  const [checkout] = await t.run(async (ctx) => await ctx.db.query("checkoutSessions").collect());

  expect(checkout?.amountCents).toBe(0);
  expect(checkout?.status).toBe("completed");
});

test("a paid Checkout is refused without a Stripe key, while a free one still registers", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "");

  const { t, event } = await eventWithDiscount("percent", 50);
  const logs = captureLogLines();

  await expect(prepareDiscounted(t, event.slug)).rejects.toThrow(
    "Checkout refused: StripeNotConfigured",
  );
  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("Set STRIPE_SECRET_KEY"),
      eventId: event._id,
    },
  ]);

  const afterRefusal = await t.run(async (ctx) => await ctx.db.query("checkoutSessions").collect());
  expect(afterRefusal).toHaveLength(0);

  await t.run(async (ctx) => await insertDiscountCode(ctx, { event, code: "FREE", type: "free" }));

  const free = await prepareDiscounted(t, event.slug, "FREE");
  expect(free.kind).toBe("registered");
});

test("retrying a completed submission returns the original ticket", async () => {
  const { t, event, prepared, submissionKey } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_completed_retry",
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_completed_retry",
  });

  const retry = await prepareForEvent(t, event.slug, "ana@example.com", submissionKey);

  expect(retry).toEqual({ kind: "registered", accessToken: accessTokenOf(completed) });
});

test("retrying a completed submission whose registration was deleted opens no second payment", async () => {
  const { t, event, prepared, submissionKey } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_deleted_registration",
  });
  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_deleted_registration",
  });
  await t.run(async (ctx) => {
    for (const ticket of await ctx.db.query("tickets").take(10)) {
      await ctx.db.delete("tickets", ticket._id);
      await ctx.db.delete("registrations", ticket.registrationId);
    }
  });

  await expect(prepareForEvent(t, event.slug, "ana@example.com", submissionKey)).rejects.toThrow(
    "Checkout refused: TicketUnavailable",
  );
  expect(await checkoutsForEmail(t, "ana@example.com")).toHaveLength(1);

  await expect(prepareForEvent(t, event.slug, "ana@example.com")).resolves.toMatchObject({
    kind: "paid",
  });
});

test("retrying the same submission reuses its Checkout inside the attach lease", async () => {
  const { t, event, prepared, submissionKey } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  vi.advanceTimersByTime(60_000);

  const retry = await prepareForEvent(t, event.slug, "ana@example.com", submissionKey);

  expect(retry).toMatchObject({ kind: "paid", checkoutId: prepared.checkoutId });

  const checkouts = await checkoutsForEmail(t, "ana@example.com");
  expect(checkouts).toHaveLength(1);
  expect(checkouts[0]?.status).toBe("pending");
});

test("a payment that arrives after the Checkout expired still registers when a seat is free", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_late_payment",
  });

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));

  const logs = captureLogLines();

  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});
  expect(logs()).toEqual([
    { level: "info", message: "Expired unpaid checkouts", checkoutsExpired: 1 },
  ]);

  const expired = await t.run(
    async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId),
  );

  expect(expired?.status).toBe("expired");
  expect(expired?.detail).toEqual({ kind: "expired" });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_late_payment",
  });

  expect(accessTokenOf(completed)).toBeTruthy();

  const state = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", prepared.checkoutId),
    registrations: await ctx.db.query("registrations").collect(),
    event: await eventWithCounts(ctx, event._id),
  }));

  expect(state.checkout?.status).toBe("completed");
  expect(state.checkout?.detail).toMatchObject({
    kind: "completed",
    registrationId: expect.any(String),
    ticketHandoffOpen: true,
  });
  expect(state.registrations).toHaveLength(1);
  expect(state.event?.registeredCount).toBe(1);
  expect(state.event?.heldCount).toBe(0);
});

test("a late payment for a submission key that already bought a ticket is refunded", async () => {
  const { t, prepared, submissionKey } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: true,
  });

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_late_first",
  });

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const second = await prepareForEvent(t, prepared.eventSlug, "ana.new@example.com", submissionKey);

  if (second.kind !== "paid") throw new Error("Expected a paid checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: second.checkoutId,
    stripeSessionId: "cs_second",
  });

  const paid = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_second",
  });

  expect(paid.kind).toBe("registered");
  await expect(
    t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_late_first" }),
  ).resolves.toEqual({ kind: "refunded" });
  expect(await t.run(async (ctx) => (await ctx.db.query("registrations").take(5)).length)).toBe(1);
});

test("a payment that arrives after the Checkout expired is refunded when the event is full", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_late_full",
  });

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});
  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { capacity: 1 });
    await addRegistrationCounts(ctx, event._id, { registeredCount: 1 });
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_late_full",
  });

  expect(completed).toEqual({ kind: "refunded" });

  const checkout = await t.run(
    async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId),
  );

  expect(checkout?.status).toBe("refunded");
  expect(await scheduledJobs(t, "refundOverflowPayment")).toHaveLength(1);
});

test("a discounted Checkout that expired and then paid consumes one use", async () => {
  const { t, event } = await eventWithDiscount("percent", 50);

  const prepared = await prepareDiscounted(t, event.slug);

  if (prepared.kind !== "paid") throw new Error("Expected a paid checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_expired_discount_paid",
  });

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const afterExpiry = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", prepared.checkoutId),
    code: await ctx.db.query("discountCodes").first(),
  }));

  expect(afterExpiry.checkout?.status).toBe("expired");
  expect(afterExpiry.checkout?.detail).toEqual({ kind: "expired" });
  expect(afterExpiry.code?.usedCount).toBe(0);

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_expired_discount_paid",
  });

  expect(accessTokenOf(completed)).toBeTruthy();

  const afterPayment = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", prepared.checkoutId),
    code: await ctx.db.query("discountCodes").first(),
    registrations: await ctx.db.query("registrations").collect(),
  }));

  expect(afterPayment.checkout?.status).toBe("completed");
  expect(afterPayment.code?.usedCount).toBe(1);
  expect(afterPayment.registrations).toHaveLength(1);
});

test("a completed Checkout ignores a later expiry sweep and an async-payment notice", async () => {
  const { t, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_completed_terminal",
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_completed_terminal",
  });

  expect(accessTokenOf(completed)).toBeTruthy();

  const before = await t.run(
    async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId),
  );

  await t.mutation(internal.checkouts.lifecycle.markProcessing, {
    stripeSessionId: "cs_completed_terminal",
  });

  vi.setSystemTime(new Date(Date.now() + CHECKOUT_TTL_MS + 60_000));
  await t.mutation(internal.checkouts.lifecycle.sweepExpired, {});

  const state = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", prepared.checkoutId),
    registrations: await ctx.db.query("registrations").collect(),
  }));

  expect(state.checkout?.status).toBe("completed");
  expect(state.checkout?.expiresAt).toBe(before?.expiresAt);
  expect(state.checkout?.detail).toMatchObject({ kind: "completed", ticketHandoffOpen: true });
  expect(state.registrations).toHaveLength(1);
});

test("a late Stripe session attach leaves a completed Checkout completed", async () => {
  const { t, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_completed_attach",
  });
  await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_completed_attach",
  });

  const attached = await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_late_attach",
  });

  expect(attached).toEqual({ superseded: false });

  const checkout = await t.run(
    async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId),
  );

  expect(checkout?.status).toBe("completed");
  expect(checkout?.stripeSessionId).toBe("cs_late_attach");
  expect(checkout?.detail).toMatchObject({ kind: "completed", ticketHandoffOpen: true });
});

test("a completed discounted Checkout keeps its consumed use and closes its Ticket handoff", async () => {
  const { t, event } = await eventWithDiscount("percent", 50);

  const prepared = await prepareDiscounted(t, event.slug);

  if (prepared.kind !== "paid") throw new Error("Expected a paid checkout");

  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_discounted_complete",
  });

  const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: "cs_discounted_complete",
  });

  expect(accessTokenOf(completed)).toBeTruthy();

  vi.advanceTimersByTime(TICKET_HANDOFF_WINDOW_MS + 1);
  await t.finishInProgressScheduledFunctions();

  const state = await t.run(async (ctx) => ({
    checkout: await ctx.db.get("checkoutSessions", prepared.checkoutId),
    code: await ctx.db.query("discountCodes").first(),
  }));

  expect(state.checkout?.status).toBe("completed");
  expect(state.checkout?.detail).toMatchObject({ kind: "completed", ticketHandoffOpen: false });
  expect(state.code?.usedCount).toBe(1);
});

test.each([
  { firstSession: "cs_older_paid", multiple: false, registrations: 1 },
  { firstSession: "cs_newer_paid", multiple: false, registrations: 1 },
  { firstSession: "cs_older_paid", multiple: true, registrations: 2 },
  { firstSession: "cs_newer_paid", multiple: true, registrations: 2 },
])(
  "late payments respect email uniqueness with $firstSession first and multiple=$multiple",
  async ({ firstSession, multiple, registrations }) => {
    const { t, event, prepared } = await preparePaidCheckout("late@example.com", {
      allowMultipleRegistrationsPerEmail: multiple,
    });

    await t.mutation(internal.checkouts.lifecycle.attachSession, {
      checkoutId: prepared.checkoutId,
      stripeSessionId: "cs_older_paid",
    });
    vi.advanceTimersByTime(CHECKOUT_TTL_MS + 1);
    await t.mutation(internal.checkouts.lifecycle.releaseIfLapsed, {
      checkoutId: prepared.checkoutId,
    });
    const second = await prepareForEvent(t, event.slug, "late@example.com");

    if (second.kind !== "paid") throw new Error("Expected a paid Checkout");
    await t.mutation(internal.checkouts.lifecycle.attachSession, {
      checkoutId: second.checkoutId,
      stripeSessionId: "cs_newer_paid",
    });
    await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: firstSession });
    const otherSession = firstSession === "cs_older_paid" ? "cs_newer_paid" : "cs_older_paid";

    const completed = await t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId: otherSession,
    });

    expect(Boolean(accessTokenOf(completed))).toBe(multiple);
    expect(completed.kind === "refunded").toBe(!multiple);
    expect(
      await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: otherSession }),
    ).toEqual(completed);
    expect(await t.run(async (ctx) => await ctx.db.query("registrations").take(10))).toHaveLength(
      registrations,
    );
  },
);

test("deleting an Event expires attached Checkouts and retains a late-payment refund path", async () => {
  const { t, event, prepared } = await preparePaidCheckout("deleted@example.com");
  await t.run(
    async (ctx) => await ctx.db.patch("events", event._id, { contactEmail: "contact@example.com" }),
  );
  const user = await t.run(async (ctx) => (await insertAdmin(ctx, event.orgId)).user);
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_deleted_event",
  });
  await t
    .withIdentity({ subject: user.subject })
    .mutation(api.events.lifecycle.remove, { eventId: event._id });
  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  const checkout = await t.run(
    async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId),
  );

  expect(checkout).not.toBeNull();
  expect(
    (await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").take(100))).some(
      (job) => job.name.includes("expireSupersededSession"),
    ),
  ).toBe(true);
  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId: "cs_deleted_event",
    }),
  ).toEqual({ kind: "refunded" });
  expect(
    await t.query(api.checkouts.lifecycle.statusBySession, { stripeSessionId: "cs_deleted_event" }),
  ).toMatchObject({ status: "refunded", contactEmail: "contact@example.com" });
});

test("a Session attached after Event deletion is expired and can still be refunded", async () => {
  const { t, event, prepared } = await preparePaidCheckout("attach-after-delete@example.com");
  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_attach_after_delete",
  });
  expect(
    await t.mutation(internal.checkouts.lifecycle.complete, {
      stripeSessionId: "cs_attach_after_delete",
    }),
  ).toEqual({ kind: "refunded" });
  expect(await t.run(async (ctx) => await ctx.db.query("registrations").take(10))).toEqual([]);
});

test("a failed refund is visible to the buyer after Event deletion", async () => {
  const { t, event, prepared } = await preparePaidCheckout("failed-deleted@example.com");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_failed_deleted",
  });
  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });
  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId: "cs_failed_deleted" });
  await t.mutation(internal.checkouts.lifecycle.markRefundFailed, {
    checkoutId: prepared.checkoutId,
  });
  expect(
    await t.query(api.checkouts.lifecycle.statusBySession, {
      stripeSessionId: "cs_failed_deleted",
    }),
  ).toMatchObject({ status: "refund-failed" });
  expect(
    await t.query(internal.communications.emailData.checkoutRefundData, {
      checkoutId: prepared.checkoutId,
    }),
  ).toMatchObject({ attendeeEmail: "failed-deleted@example.com", eventName: event.name });
});

test("deleting an Event does not retrieve long-expired Stripe Sessions", async () => {
  const { t, event, prepared } = await preparePaidCheckout("old-expired@example.com");
  await t.mutation(internal.checkouts.lifecycle.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_long_expired",
  });
  vi.advanceTimersByTime(CHECKOUT_TTL_MS + 1);
  await t.mutation(internal.checkouts.lifecycle.releaseIfLapsed, {
    checkoutId: prepared.checkoutId,
  });
  await t.run(
    async (ctx) =>
      await ctx.db.patch("checkoutSessions", prepared.checkoutId, { stripeExpiresAt: 1 }),
  );
  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  const jobs = await t.run(
    async (ctx) => await ctx.db.system.query("_scheduled_functions").take(100),
  );

  expect(jobs.filter((job) => job.name.includes("expireSupersededSession"))).toHaveLength(0);
  expect(
    await t.run(async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId)),
  ).not.toBeNull();
});

test("a Checkout event that its state refuses is a defect and writes nothing", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id, ticketPriceCents: 2_000 });
    const now = Date.now();

    return await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      searchText: "",
      fieldValues: {},
      amountCents: 2_000,
      status: "pending",
      detail: { kind: "pending", seatHeld: false, discountReserved: false },
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000) + 3_600,
      expiresAt: now + 60_000,
      updatedAt: now,
    });
  });

  await expect(
    t.run(async (ctx) => {
      const checkout = await ctx.db.get("checkoutSessions", seeded);

      if (!checkout) throw new Error("Expected the seeded Checkout");

      await applyCheckoutEvent(ctx, checkout, { type: "ticket-handoff-closed", now: Date.now() });
    }),
  ).rejects.toThrow("A pending checkout cannot handle ticket-handoff-closed");

  const stored = await t.run(async (ctx) => await ctx.db.get("checkoutSessions", seeded));

  expect(stored?.detail).toEqual({ kind: "pending", seatHeld: false, discountReserved: false });
});
