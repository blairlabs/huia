/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { insertEvent } from "@/convex/events/edit";
import { insertAdmin, insertOrganization } from "@/convex/test/huiaFixtures";
import { insertRegistrationWithTicket } from "@/convex/lib/registrations";
import { LIST_LIMIT } from "@/shared/limits";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";
import { DAY_MS } from "@/shared/registration-days";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUpOrganization() {
  const t = convexTest(schema, modules);

  const { orgId, subject } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, organization._id);

    return { orgId: organization._id, subject: user.subject };
  });

  return { t, orgId, asAdmin: t.withIdentity({ subject }) };
}

test("the overview working set finds an upcoming Event behind LIST_LIMIT past Events", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const upcomingId = await t.run(async (ctx) => {
    const eventId = await insertEvent(ctx, {
      orgId,
      name: "Upcoming",
      status: "accepting",
      startDate: today + 7 * DAY_MS,
    });

    for (let index = 0; index < LIST_LIMIT; index += 1) {
      await insertEvent(ctx, {
        orgId,
        name: `Past ${index}`,
        status: "accepting",
        startDate: today - 30 * DAY_MS,
      });
    }

    return eventId;
  });

  const workingSet = await asAdmin.query(api.events.queries.workingSetForOrg, { orgId });

  expect(workingSet.events.map((event) => event._id)).toEqual([upcomingId]);
  expect(workingSet.hasEvents).toBe(true);
});

test("an Organisation with no Events reports an empty working set", async () => {
  const { asAdmin, orgId } = await setUpOrganization();

  const workingSet = await asAdmin.query(api.events.queries.workingSetForOrg, { orgId });

  expect(workingSet).toEqual({ events: [], hasEvents: false });
});

async function registerOnce(
  t: Awaited<ReturnType<typeof setUpOrganization>>["t"],
  eventId: Awaited<ReturnType<typeof insertEvent>>,
  email: string,
) {
  return await t.run(async (ctx) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new Error("Event missing");

    const { registrationId } = await insertRegistrationWithTicket(ctx, {
      event,
      name: "Participant",
      email,
      fieldValues: {},
      sendConfirmationEmail: false,
    });

    await ctx.db.patch("events", eventId, { registeredCount: event.registeredCount + 1 });

    return registrationId;
  });
}

test("daily registrations count each Registration on its day and drop deleted ones", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const eventId = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId, name: "Meetup", status: "accepting" }),
  );

  const first = await registerOnce(t, eventId, "first@example.com");

  await registerOnce(t, eventId, "second@example.com");

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, { orgId, today })).toEqual([
    { day: today, count: 2 },
  ]);

  await asAdmin.mutation(api.registrations.remove, { registrationId: first });

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, { orgId, today })).toEqual([
    { day: today, count: 1 },
  ]);
});

test("daily registrations only cover the last 60 days", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  await t.run(async (ctx) => {
    await ctx.db.insert("registrationDays", { orgId, day: today - 60 * DAY_MS, count: 4 });
    await ctx.db.insert("registrationDays", { orgId, day: today - 59 * DAY_MS, count: 3 });
    await ctx.db.insert("registrationDays", { orgId, day: today + DAY_MS, count: 9 });
  });

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, { orgId, today })).toEqual([
    { day: today - 59 * DAY_MS, count: 3 },
  ]);
});

test("deleting an Event removes its Registrations from the daily counts", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const eventId = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId, name: "Meetup", status: "accepting" }),
  );

  await registerOnce(t, eventId, "first@example.com");
  await asAdmin.mutation(api.events.lifecycle.remove, { eventId });
  await t.finishAllScheduledFunctions(() => {});

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, { orgId, today })).toEqual([]);
});

test("daily registrations require an Admin of the Organisation", async () => {
  const { t, orgId } = await setUpOrganization();

  await expect(
    t.query(api.analytics.dailyRegistrationsForOrg, { orgId, today: 0 }),
  ).rejects.toThrow("You do not have access to this organisation");
});

test("a Registration is removed from the day it was counted on after the time zone changes", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-16T20:00:00Z"));
  onTestFinished(() => {
    vi.useRealTimers();
  });

  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  expect(todayInTimeZone("Pacific/Honolulu")).toBe(today - DAY_MS);

  const eventId = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId, name: "Meetup", status: "accepting" }),
  );

  const registrationId = await registerOnce(t, eventId, "first@example.com");

  await t.run(async (ctx) => {
    await ctx.db.insert("registrationDays", { orgId, day: today - DAY_MS, count: 5 });
    await ctx.db.patch("organizations", orgId, { timeZone: "Pacific/Honolulu" });
  });
  await asAdmin.mutation(api.registrations.remove, { registrationId });

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, { orgId, today })).toEqual([
    { day: today - DAY_MS, count: 5 },
  ]);
});
