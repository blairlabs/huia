/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { insertEvent } from "@/convex/events/edit";
import {
  insertAdmin,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import { insertRegistrationWithTicket } from "@/convex/lib/registrations";
import { REGISTRATION_DAY_SHARDS } from "@/convex/lib/registrationDays";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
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
      status: "open",
      startDate: today + 7 * DAY_MS,
    });

    for (let index = 0; index < LIST_LIMIT; index += 1) {
      await insertEvent(ctx, {
        orgId,
        name: `Past ${index}`,
        status: "open",
        startDate: today - 30 * DAY_MS,
      });
    }

    return eventId;
  });

  const workingSet = await asAdmin.query(api.events.queries.workingSetForOrg, {});

  expect(workingSet.events.map((event) => event._id)).toEqual([upcomingId]);
  expect(workingSet.hasEvents).toBe(true);
});

test.each([
  { timeZone: "Pacific/Auckland", lateOnLastDay: "2026-03-10T23:00:00+13:00" },
  { timeZone: "America/New_York", lateOnLastDay: "2026-03-10T23:00:00-04:00" },
])(
  "the overview working set keeps an Event late on its last day in $timeZone",
  async ({ timeZone, lateOnLastDay }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(lateOnLastDay));
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const { t, orgId, asAdmin } = await setUpOrganization();
    const lastDay = Date.UTC(2026, 2, 10);

    const eventId = await t.run(async (ctx) => {
      await ctx.db.patch("organizations", orgId, { timeZone });

      return await insertEvent(ctx, {
        orgId,
        name: "Conference",
        status: "open",
        startDate: lastDay - DAY_MS,
        endDate: lastDay,
      });
    });

    const workingSet = await asAdmin.query(api.events.queries.workingSetForOrg, {});

    expect(workingSet.events.map((event) => event._id)).toEqual([eventId]);
  },
);

test("an Organisation with no Events reports an empty working set", async () => {
  const { asAdmin } = await setUpOrganization();

  const workingSet = await asAdmin.query(api.events.queries.workingSetForOrg, {});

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
      confirmationEmailDelayMs: null,
    });

    await addRegistrationCounts(ctx, event._id, { registeredCount: 1 });

    return registrationId;
  });
}

test("daily registrations count each Registration on its day and drop deleted ones", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const eventId = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId, name: "Meetup", status: "open" }),
  );

  const first = await registerOnce(t, eventId, "first@example.com");

  await registerOnce(t, eventId, "second@example.com");

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual([
    { day: today, count: 2 },
  ]);

  await asAdmin.mutation(api.registrations.remove, { registrationId: first });

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual([
    { day: today, count: 1 },
  ]);
});

test("daily registrations spread one day over shards and stay exact through a bulk delete", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const eventId = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId, name: "Meetup", status: "open" }),
  );

  const registrationIds = [];

  for (let index = 0; index < 12; index += 1) {
    registrationIds.push(await registerOnce(t, eventId, `participant${index}@example.com`));
  }

  const rows = await t.run(
    async (ctx) => await ctx.db.query("registrationDays").take(REGISTRATION_DAY_SHARDS + 1),
  );

  expect(new Set(rows.map((row) => row.shard)).size).toBeGreaterThan(1);
  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual([
    { day: today, count: 12 },
  ]);

  await asAdmin.mutation(api.registrations.removeMany, {
    registrationIds: registrationIds.slice(0, 7),
  });

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual([
    { day: today, count: 5 },
  ]);
});

test("deleting a Registration counted before sharding takes it from the day's unsharded row", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const { eventId, legacyId } = await t.run(async (ctx) => {
    const id = await insertEvent(ctx, { orgId, name: "Meetup", status: "open" });
    const event = await ctx.db.get("events", id);

    if (!event) throw new Error("Event missing");

    const { registration } = await insertRegistration(ctx, { event });

    await ctx.db.insert("registrationDays", { orgId, day: today, count: 2 });

    return { eventId: id, legacyId: registration._id };
  });

  await registerOnce(t, eventId, "sharded@example.com");

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual([
    { day: today, count: 3 },
  ]);

  await asAdmin.mutation(api.registrations.remove, { registrationId: legacyId });

  const rows = await t.run(async (ctx) => await ctx.db.query("registrationDays").take(3));

  expect(rows.map(({ shard, count }) => ({ sharded: shard !== undefined, count }))).toEqual([
    { sharded: false, count: 1 },
    { sharded: true, count: 1 },
  ]);
});

test("daily registrations cover the 60 days the overview shows, even with two days ahead of today, and stop there", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  await t.run(async (ctx) => {
    for (let daysAgo = -2; daysAgo <= 65; daysAgo += 1) {
      for (let shard = 0; shard < REGISTRATION_DAY_SHARDS; shard += 1) {
        await ctx.db.insert("registrationDays", {
          orgId,
          day: today - daysAgo * DAY_MS,
          shard,
          count: 1,
        });
      }
    }
  });

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual(
    Array.from({ length: 62 }, (_, index) => ({
      day: today + (2 - index) * DAY_MS,
      count: REGISTRATION_DAY_SHARDS,
    })),
  );
});

test("a page opened before the deploy, which still sends its day, gets its daily registrations", async () => {
  const { asAdmin } = await setUpOrganization();

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, { today: 0 })).toEqual([]);
});

test("deleting an Event removes its Registrations from the daily counts", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();

  const eventId = await t.run(
    async (ctx) => await insertEvent(ctx, { orgId, name: "Meetup", status: "open" }),
  );

  await registerOnce(t, eventId, "first@example.com");
  await asAdmin.mutation(api.events.lifecycle.remove, { eventId });
  await t.finishAllScheduledFunctions(() => {});

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual([]);
});

test("daily registrations require an Admin of the Organisation", async () => {
  const { t } = await setUpOrganization();

  await expect(t.query(api.analytics.dailyRegistrationsForOrg, {})).rejects.toThrow(
    "You do not have access to this organisation",
  );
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
    async (ctx) => await insertEvent(ctx, { orgId, name: "Meetup", status: "open" }),
  );

  const registrationId = await registerOnce(t, eventId, "first@example.com");

  await t.run(async (ctx) => {
    await ctx.db.insert("registrationDays", { orgId, day: today - DAY_MS, count: 5 });
    await ctx.db.patch("organizations", orgId, { timeZone: "Pacific/Honolulu" });
  });
  await asAdmin.mutation(api.registrations.remove, { registrationId });

  expect(await asAdmin.query(api.analytics.dailyRegistrationsForOrg, {})).toEqual([
    { day: today - DAY_MS, count: 5 },
  ]);
});
