/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import schema from "@/convex/schema";
import {
  CAMPAIGN_AUDIENCE_COUNT_LIMIT,
  EMAIL_AUDIENCE_READ_BUDGET_BYTES,
  EMAIL_SUPPRESSION_MAX_BYTES,
  REGISTRATION_MAX_BYTES,
  WAITLIST_AUDIENCE_COUNT_LIMIT,
  WAITLIST_ENTRY_MAX_BYTES,
} from "@/shared/limits";
import { countCampaignAudience } from "@/convex/communications/campaignDispatch";
import { countWaitlistEmailsToQueue } from "@/convex/lib/waitlistEmails";
import { personIndexFields } from "@/convex/lib/tablePages";
import {
  insertEvent,
  insertOrganization,
  insertRegistration,
  type TestConvexApp,
} from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const COUNT_LIMIT = 2;

async function waitlistEmailCount(
  t: TestConvexApp,
  { pending, notified }: { pending: number; notified: number },
) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    for (let index = 0; index < pending + notified; index += 1) {
      const email = `waiting${index}@example.com`;

      await ctx.db.insert("waitlistEntries", {
        eventId: event._id,
        name: email,
        email,
        ...personIndexFields(email, email),
        notifiedAt: index < notified ? 1_000 : undefined,
        updatedAt: 1_000,
      });
    }

    await ctx.db.patch("events", event._id, { waitlistCount: pending + notified });
    const updated = await ctx.db.get("events", event._id);

    if (!updated) throw new Error("Event missing");

    return await countWaitlistEmailsToQueue(ctx, updated, COUNT_LIMIT);
  });
}

async function campaignAudienceCount(t: TestConvexApp, registrations: number) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    for (let index = 0; index < registrations; index += 1) {
      await insertRegistration(ctx, { event, email: `participant${index}@example.com` });
    }

    await ctx.db.insert("emailSuppressions", {
      address: "participant0@example.com",
      reason: "hard_bounce",
    });
    const updated = await ctx.db.get("events", event._id);

    if (!updated) throw new Error("Event missing");

    return await countCampaignAudience(ctx, updated, COUNT_LIMIT);
  });
}

test("the Waitlist email count is exact within the bound", async () => {
  const t = convexTest(schema, modules);

  expect(await waitlistEmailCount(t, { pending: 2, notified: 1 })).toBe(2);
});

test("the Waitlist email count past the bound reports the Waitlist's stored total", async () => {
  const t = convexTest(schema, modules);

  expect(await waitlistEmailCount(t, { pending: 3, notified: 1 })).toBe(4);
});

test("the Campaign audience count within the bound skips suppressed addresses", async () => {
  const t = convexTest(schema, modules);

  expect(await campaignAudienceCount(t, 2)).toBe(1);
});

test("the Campaign audience count past the bound reports the Event's stored Registration total", async () => {
  const t = convexTest(schema, modules);

  expect(await campaignAudienceCount(t, 3)).toBe(3);
});

test("(CAMPAIGN_AUDIENCE_COUNT_LIMIT + 1) × (REGISTRATION_MAX_BYTES + EMAIL_SUPPRESSION_MAX_BYTES) fits the 4 MiB read budget, half of Convex's 8 MiB", () => {
  expect(CAMPAIGN_AUDIENCE_COUNT_LIMIT).toBe(12);
  expect(
    (CAMPAIGN_AUDIENCE_COUNT_LIMIT + 1) * (REGISTRATION_MAX_BYTES + EMAIL_SUPPRESSION_MAX_BYTES),
  ).toBeLessThanOrEqual(EMAIL_AUDIENCE_READ_BUDGET_BYTES);
});

test("(WAITLIST_AUDIENCE_COUNT_LIMIT + 1) × WAITLIST_ENTRY_MAX_BYTES fits the 4 MiB read budget, half of Convex's 8 MiB", () => {
  expect(WAITLIST_AUDIENCE_COUNT_LIMIT).toBe(493);
  expect((WAITLIST_AUDIENCE_COUNT_LIMIT + 1) * WAITLIST_ENTRY_MAX_BYTES).toBeLessThanOrEqual(
    EMAIL_AUDIENCE_READ_BUDGET_BYTES,
  );
});
