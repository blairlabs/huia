/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { SESSION_ATTACH_LEASE_MS, TICKET_HANDOFF_WINDOW_MS } from "./lib/limits";
import schema from "./schema";
import { insertEvent, insertOrganization, nextSubmissionKey } from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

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
  options: { allowMultipleRegistrationsPerEmail?: boolean } = {},
) {
  const t = convexTest(schema, modules);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
      allowMultipleRegistrationsPerEmail: options.allowMultipleRegistrationsPerEmail,
    });
  });

  const submissionKey = nextSubmissionKey();

  const prepared = await t.mutation(internal.checkouts.prepare, {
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
  t: ReturnType<typeof convexTest>,
  eventSlug: string,
  email: string,
  submissionKey = nextSubmissionKey(),
) {
  return t.mutation(internal.checkouts.prepare, {
    eventSlug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    submissionKey,
  });
}

async function checkoutsForEmail(t: ReturnType<typeof convexTest>, email: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.query("checkoutSessions").take(10)).filter(
      (checkout) => checkout.attendeeEmail === email,
    ),
  );
}

async function scheduledJobs(t: ReturnType<typeof convexTest>, name: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").take(100)).filter(
      (job) => job.state.kind === "pending" && job.name.includes(name),
    ),
  );
}

test("a paid checkout creates exactly one registration and one ticket", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_test_paid",
  });

  const completed = await t.mutation(internal.checkouts.complete, {
    stripeSessionId: "cs_test_paid",
  });

  expect(completed?.accessToken).toBeTruthy();

  const state = await t.run(async (ctx) => ({
    registrations: await ctx.db.query("registrations").collect(),
    tickets: await ctx.db.query("tickets").collect(),
    event: await ctx.db.get("events", event._id),
  }));

  expect(state.registrations).toHaveLength(1);
  expect(state.registrations[0]?.attendeeEmail).toBe("ana@example.com");
  expect(state.tickets).toHaveLength(1);
  expect(state.tickets[0]?.accessToken).toBe(completed?.accessToken);
  expect(state.event?.registeredCount).toBe(1);
});

test("a replayed webhook returns the original ticket without registering twice", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_test_replayed",
  });

  const first = await t.mutation(internal.checkouts.complete, {
    stripeSessionId: "cs_test_replayed",
  });

  const replay = await t.mutation(internal.checkouts.complete, {
    stripeSessionId: "cs_test_replayed",
  });

  expect(replay?.accessToken).toBe(first?.accessToken);

  const state = await t.run(async (ctx) => ({
    registrations: await ctx.db.query("registrations").collect(),
    tickets: await ctx.db.query("tickets").collect(),
    event: await ctx.db.get("events", event._id),
  }));

  expect(state.registrations).toHaveLength(1);
  expect(state.tickets).toHaveLength(1);
  expect(state.event?.registeredCount).toBe(1);
});

test("the success page hands over the Ticket while the Checkout is recent", async () => {
  const { t, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_test_handoff_open",
  });

  const completed = await t.mutation(internal.checkouts.complete, {
    stripeSessionId: "cs_test_handoff_open",
  });

  const status = await t.query(api.checkouts.statusBySession, {
    stripeSessionId: "cs_test_handoff_open",
  });

  expect(status).toEqual({ status: "completed", accessToken: completed?.accessToken });
});

test("the Stripe session id stops returning the Ticket once the handoff window closes", async () => {
  const { t, prepared } = await preparePaidCheckout("ana@example.com");

  await t.mutation(internal.checkouts.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_test_handoff_closed",
  });

  await t.mutation(internal.checkouts.complete, {
    stripeSessionId: "cs_test_handoff_closed",
  });

  vi.advanceTimersByTime(TICKET_HANDOFF_WINDOW_MS + 1);
  await t.finishInProgressScheduledFunctions();

  const status = await t.query(api.checkouts.statusBySession, {
    stripeSessionId: "cs_test_handoff_closed",
  });

  expect(status).toEqual({ status: "completed" });
});

test("a competing attempt inside the attach lease is refused", async () => {
  const { t, event } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS - 1);

  await expect(prepareForEvent(t, event.slug, "ana@example.com")).rejects.toThrow(
    "A checkout for this email is already in progress. Complete it or try again shortly.",
  );

  const checkouts = await checkoutsForEmail(t, "ana@example.com");

  expect(checkouts).toHaveLength(1);
  expect(checkouts[0]?.status).toBe("pending");
  expect(checkouts[0]?.attachingUntil).toBeGreaterThan(Date.now());
});

test("an attempt after the attach lease expires the old Checkout", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS);

  const next = await prepareForEvent(t, event.slug, "ana@example.com");
  expect(next.kind).toBe("paid");

  const checkouts = await checkoutsForEmail(t, "ana@example.com");
  const old = checkouts.find((checkout) => checkout._id === prepared.checkoutId);
  const current = checkouts.find((checkout) => checkout._id !== prepared.checkoutId);

  expect(old?.status).toBe("expired");
  expect(current?.status).toBe("pending");
  expect(current?.attachingUntil).toBeGreaterThan(Date.now());
});

test("a session attached to a superseded Checkout reports superseded and expires it", async () => {
  const { t, event, prepared } = await preparePaidCheckout("ana@example.com", {
    allowMultipleRegistrationsPerEmail: false,
  });

  vi.advanceTimersByTime(SESSION_ATTACH_LEASE_MS);
  await prepareForEvent(t, event.slug, "ana@example.com");

  const attached = await t.mutation(internal.checkouts.attachSession, {
    checkoutId: prepared.checkoutId,
    stripeSessionId: "cs_superseded",
  });

  expect(attached).toEqual({ superseded: true });

  const checkout = await t.run(
    async (ctx) => await ctx.db.get("checkoutSessions", prepared.checkoutId),
  );

  expect(checkout?.status).toBe("expired");
  expect(checkout?.stripeSessionId).toBe("cs_superseded");
  expect(checkout?.attachingUntil).toBeUndefined();

  const expiryJobs = await scheduledJobs(t, "expireSupersededSession");
  expect(expiryJobs).toHaveLength(1);
  expect(expiryJobs[0]?.args[0]).toMatchObject({ stripeSessionId: "cs_superseded" });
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
