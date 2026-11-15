/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  nextSubmissionKey,
} from "@/convex/test/lecternFixtures";
import type { TestConvexApp } from "@/convex/test/lecternFixtures";

afterEach(() => {
  vi.useRealTimers();
});

async function setup(status: "accepting" | "waitlist" = "accepting") {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const event = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return await insertEvent(ctx, { orgId: org._id, status });
  });

  return { t, event };
}

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

function register(t: TestConvexApp, eventSlug: string, index: number) {
  return t.mutation(api.registrations.register, {
    eventSlug,
    attendeeName: "Participant",
    attendeeEmail: `participant${index}@example.com`,
    answers: {},
  });
}

test("registration bursts are bounded, recover with time and leave no partial registration", async () => {
  vi.useFakeTimers();
  const { t, event } = await setup();

  for (let index = 0; index < 40; index += 1) {
    await register(t, event.slug, index);
  }

  await expect(register(t, event.slug, 40)).rejects.toThrow("Too many submissions");

  const blocked = await t.run(async (ctx) => ({
    event: await ctx.db.get("events", event._id),
    registrations: await ctx.db.query("registrations").take(100),
    tickets: await ctx.db.query("tickets").take(100),
  }));

  expect(blocked.event?.registeredCount).toBe(40);
  expect(blocked.registrations).toHaveLength(40);
  expect(blocked.tickets).toHaveLength(40);
  vi.setSystemTime(Date.now() + 60_000);
  await expect(register(t, event.slug, 40)).resolves.toHaveProperty("accessToken");
});

test("checkout cannot bypass registration quotas and completed retries still succeed", async () => {
  vi.useFakeTimers();
  const { t, event } = await setup();

  for (let index = 0; index < 39; index += 1) {
    await register(t, event.slug, index);
  }

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { ticketPriceCents: 100 });
    await insertDiscountCode(ctx, { event, code: "FREE", value: 100 });
  });

  const request = {
    eventSlug: event.slug,
    attendeeName: "Participant",
    attendeeEmail: "checkout@example.com",
    answers: {},
    submissionKey: nextSubmissionKey(),
    discountCode: "FREE",
  };

  const completed = await t.mutation(internal.checkouts.lifecycle.prepare, request);

  await expect(t.mutation(internal.checkouts.lifecycle.prepare, request)).resolves.toEqual(
    completed,
  );
  await expect(
    t.mutation(internal.checkouts.lifecycle.prepare, {
      ...request,
      attendeeEmail: "another@example.com",
      submissionKey: nextSubmissionKey(),
    }),
  ).rejects.toThrow("Too many submissions");
});

test("waitlist retries are idempotent at the limit and another event has its own allowance", async () => {
  vi.useFakeTimers();
  const { t, event } = await setup("waitlist");

  const join = (index: number) =>
    t.mutation(api.waitlist.join, {
      eventSlug: event.slug,
      name: "Participant",
      email: `participant${index}@example.com`,
    });

  for (let index = 0; index < 40; index += 1) {
    await join(index);
  }

  await expect(join(0)).resolves.toMatchObject({ alreadyJoined: true });
  await expect(join(40)).rejects.toThrow("Too many submissions");

  const other = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return await insertEvent(ctx, { orgId: org._id });
  });

  await expect(register(t, other.slug, 0)).resolves.toHaveProperty("accessToken");
  const updated = await t.run((ctx) => ctx.db.get("events", event._id));

  expect(updated?.waitlistCount).toBe(40);
});
