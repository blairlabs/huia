/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { holdSeat, releaseSeat } from "@/convex/checkouts/seatHold";
import {
  addRegistrationCounts,
  readRegistrationCounts,
  withRegistrationCounts,
} from "@/convex/lib/registrationCounts";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  registerVerified,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUp(capacity: number) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const { event, admin } = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return {
      event: await insertEvent(ctx, { orgId: org._id, capacity }),
      admin: await insertAdmin(ctx, org._id),
    };
  });

  return { t, event, asAdmin: t.withIdentity({ subject: admin.user.subject }) };
}

async function register(t: TestConvexApp, eventSlug: string, index: number) {
  return await registerVerified(t, {
    eventSlug,
    attendeeName: `Participant ${index}`,
    attendeeEmail: `participant${index}@example.com`,
    answers: {},
  });
}

async function storedCounts(t: TestConvexApp, eventId: Id<"events">) {
  return await t.run(async (ctx) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new Error("Event missing");

    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(100);

    return {
      stored: await readRegistrationCounts(ctx, event._id),
      registered: registrations.filter((reg) => reg.capacityReleasedAt === undefined).length,
    };
  });
}

test("Registrations, Seat holds and deletes keep counts exact without writing the Event", async () => {
  const { t, event, asAdmin } = await setUp(5);
  const before = await t.run(async (ctx) => await ctx.db.get("events", event._id));
  const registered = [];

  for (let index = 0; index < 4; index += 1) registered.push(await register(t, event.slug, index));

  await t.run(async (ctx) => {
    await holdSeat(ctx, event._id);
  });

  await expect(register(t, event.slug, 9)).rejects.toThrow("This event is full");
  expect(await t.run(async (ctx) => await ctx.db.get("events", event._id))).toEqual(before);

  let counts = await storedCounts(t, event._id);

  expect(counts.stored).toEqual({
    registeredCount: 4,
    heldCount: 1,
    releasedRegistrationCount: 0,
    waitlistCount: 0,
  });
  expect(counts.stored.registeredCount).toBe(counts.registered);

  await t.run(async (ctx) => {
    await releaseSeat(ctx, event._id);
    await releaseSeat(ctx, event._id);
  });
  await asAdmin.mutation(api.registrations.remove, {
    registrationId: itemAt(registered, 0).registrationId,
  });
  await asAdmin.mutation(api.registrations.removeMany, {
    registrationIds: registered.slice(1, 3).map(({ registrationId }) => registrationId),
  });

  counts = await storedCounts(t, event._id);

  expect(counts.stored).toEqual({
    registeredCount: 1,
    heldCount: 0,
    releasedRegistrationCount: 0,
    waitlistCount: 0,
  });
  expect(counts.stored.registeredCount).toBe(counts.registered);
  expect(await t.query(api.events.queries.getPublic, { eventSlug: event.slug })).toMatchObject({
    event: { spotsRemaining: 4 },
  });
});

test("an Event whose Registration counts were stored on it before keeps Capacity exact", async () => {
  const { t, event, asAdmin } = await setUp(3);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { registeredCount: 1, heldCount: 1 });
  });

  const fresh = await register(t, event.slug, 1);

  await expect(register(t, event.slug, 2)).rejects.toThrow("This event is full");

  await t.run(async (ctx) => {
    await releaseSeat(ctx, event._id);
  });
  await asAdmin.mutation(api.registrations.remove, { registrationId: fresh.registrationId });

  expect((await storedCounts(t, event._id)).stored).toEqual({
    registeredCount: 1,
    heldCount: 0,
    releasedRegistrationCount: 0,
    waitlistCount: 0,
  });

  await register(t, event.slug, 3);
  await register(t, event.slug, 4);
  await expect(register(t, event.slug, 5)).rejects.toThrow("This event is full");
});

test("passing an Event whose counts are already filled in can't count its stored counts twice", async () => {
  const { t, event } = await setUp(10);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { registeredCount: 2, heldCount: 1 });
  });
  await register(t, event.slug, 1);

  const counts = await t.run(async (ctx) => {
    const stored = await ctx.db.get("events", event._id);

    if (!stored) throw new Error("Event missing");

    const once = await withRegistrationCounts(ctx, stored);
    const twice = await withRegistrationCounts(ctx, once);

    await addRegistrationCounts(ctx, once._id, { heldCount: -1 });

    return {
      once: await readRegistrationCounts(ctx, once._id),
      twice: { registeredCount: twice.registeredCount, heldCount: twice.heldCount },
    };
  });

  expect(counts.twice).toEqual({ registeredCount: 3, heldCount: 1 });
  expect(counts.once).toEqual({
    registeredCount: 3,
    heldCount: 0,
    releasedRegistrationCount: 0,
    waitlistCount: 0,
  });
});

test("counts never go below zero, and deleting an Event deletes its counts row", async () => {
  const { t, event, asAdmin } = await setUp(0);

  await t.run(async (ctx) => {
    await releaseSeat(ctx, event._id);
  });
  await register(t, event.slug, 1);

  expect((await storedCounts(t, event._id)).stored).toEqual({
    registeredCount: 1,
    heldCount: 0,
    releasedRegistrationCount: 0,
    waitlistCount: 0,
  });

  await asAdmin.mutation(api.events.lifecycle.remove, { eventId: event._id });
  await t.finishAllScheduledFunctions(() => {});

  expect(
    await t.run(async (ctx) => await ctx.db.query("eventRegistrationCounts").first()),
  ).toBeNull();
});
