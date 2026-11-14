/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { insertEvent } from "@/convex/events";
import { insertAdmin, insertOrganization } from "@/convex/test/lecternFixtures";
import { LIST_LIMIT } from "@/shared/limits";
import { DEFAULT_TIME_ZONE, todayInTimeZone } from "@/shared/time-zone";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const DAY_MS = 24 * 60 * 60 * 1000;

async function setUpOrganization() {
  const t = convexTest(schema, modules);

  const { orgId, subject } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, organization._id);

    return { orgId: organization._id, subject: user.subject };
  });

  return { t, orgId, asAdmin: t.withIdentity({ subject }) };
}

test("Organisation totals report the cap once an Organisation passes LIST_LIMIT Events", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();

  await t.run(async (ctx) => {
    for (let index = 0; index < LIST_LIMIT + 1; index += 1) {
      await insertEvent(ctx, { orgId, name: `Event ${index}`, status: "accepting" });
    }
  });

  const totals = await asAdmin.query(api.analytics.forOrg, { orgId });

  expect(totals).toEqual({
    events: LIST_LIMIT,
    publicEvents: LIST_LIMIT,
    totalRegistrations: 0,
    totalCheckedIn: 0,
    capped: true,
  });
});

test("Organisation totals are exact at LIST_LIMIT Events", async () => {
  const { t, orgId, asAdmin } = await setUpOrganization();

  await t.run(async (ctx) => {
    for (let index = 0; index < LIST_LIMIT; index += 1) {
      await insertEvent(ctx, { orgId, name: `Event ${index}`, status: "draft" });
    }
  });

  const totals = await asAdmin.query(api.analytics.forOrg, { orgId });

  expect(totals).toMatchObject({ events: LIST_LIMIT, publicEvents: 0, capped: false });
});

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

  const workingSet = await asAdmin.query(api.events.workingSetForOrg, { orgId });

  expect(workingSet.map((event) => event._id)).toEqual([upcomingId]);
});
