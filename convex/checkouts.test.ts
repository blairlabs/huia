/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { TICKET_HANDOFF_WINDOW_MS } from "./lib/limits";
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

async function preparePaidCheckout(email: string) {
  const t = convexTest(schema, modules);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });
  });

  const prepared = await t.mutation(internal.checkouts.prepare, {
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
    submissionKey: nextSubmissionKey(),
  });

  if (prepared.kind !== "paid") throw new Error("Expected a paid checkout");

  return { t, event, prepared };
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
