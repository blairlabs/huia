import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import { createTestConvex } from "./lecternTestBackend";
import { insertEvent, insertOrganization } from "./test/lecternFixtures";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

async function preparePaidCheckout(email: string) {
  const t = createTestConvex();
  const { org, event } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, {
      orgId: organization._id,
      ticketPriceCents: 2_500,
    });
    return { org: organization, event };
  });

  const prepared = await t.mutation(internal.checkouts.prepare, {
    orgSlug: org.slug,
    eventSlug: event.slug,
    attendeeName: "Ana Ngata",
    attendeeEmail: email,
    answers: {},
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
    event: await ctx.db.get(event._id),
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
    event: await ctx.db.get(event._id),
  }));

  expect(state.registrations).toHaveLength(1);
  expect(state.tickets).toHaveLength(1);
  expect(state.event?.registeredCount).toBe(1);
});
