/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import schema from "@/convex/schema";
import { countCampaignAudience } from "@/convex/communications/campaignDispatch";
import { countWaitlistEmailsToQueue } from "@/convex/lib/waitlistEmails";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { personIndexFields } from "@/convex/lib/tablePages";
import {
  insertEvent,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const COUNT_LIMIT = 2;
const NOW = Date.UTC(2026, 9, 28);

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
        notifiedAt: index < notified ? NOW : undefined,
        updatedAt: 1_000,
      });
    }

    await addRegistrationCounts(ctx, event._id, { waitlistCount: pending + notified });
    const updated = await ctx.db.get("events", event._id);

    if (!updated) throw new Error("Event missing");

    return await countWaitlistEmailsToQueue(ctx, updated, NOW, COUNT_LIMIT);
  });
}

async function campaignAudienceCount(
  t: TestConvexApp,
  { registrations, suppressed }: { registrations: string[]; suppressed: string[] },
) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    for (const email of registrations) await insertRegistration(ctx, { event, email });

    for (const address of suppressed) {
      await ctx.db.insert("emailSuppressions", { address, reason: "hard_bounce" });
    }

    const updated = await ctx.db.get("events", event._id);

    if (!updated) throw new Error("Event missing");

    return await countCampaignAudience(ctx, updated, COUNT_LIMIT, COUNT_LIMIT);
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

test("the Campaign audience is the Registrations minus those whose address is suppressed, counting repeat Registrations and ignoring other Events' addresses", async () => {
  const t = convexTest(schema, modules);

  expect(
    await campaignAudienceCount(t, {
      registrations: ["ana@example.com", "ana@example.com", "bo@example.com", "cy@example.com"],
      suppressed: ["ana@example.com", "elsewhere@example.com"],
    }),
  ).toBe(2);
});

test("the Campaign audience is the Registration total when the suppression list exceeds its count limit", async () => {
  const t = convexTest(schema, modules);

  expect(
    await campaignAudienceCount(t, {
      registrations: ["ana@example.com", "bo@example.com", "cy@example.com"],
      suppressed: ["ana@example.com", "bo@example.com", "elsewhere@example.com"],
    }),
  ).toBe(3);
});

test("the Campaign audience is the Registration total when one suppressed address has more Registrations than the suppressed Registration count limit", async () => {
  const t = convexTest(schema, modules);

  expect(
    await campaignAudienceCount(t, {
      registrations: ["ana@example.com", "ana@example.com", "ana@example.com", "bo@example.com"],
      suppressed: ["ana@example.com"],
    }),
  ).toBe(4);
});
