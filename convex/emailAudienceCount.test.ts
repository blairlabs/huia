/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import schema from "@/convex/schema";
import {
  EMAIL_AUDIENCE_READ_BUDGET_BYTES,
  EMAIL_SUPPRESSION_MAX_BYTES,
  REGISTRATION_MAX_BYTES,
  SUPPRESSED_REGISTRATION_READ_BUDGET_BYTES,
  SUPPRESSED_REGISTRATION_READ_LIMIT,
  SUPPRESSION_SCAN_LIMIT,
  SUPPRESSION_SCAN_READ_BUDGET_BYTES,
  WAITLIST_AUDIENCE_COUNT_LIMIT,
  WAITLIST_ENTRY_MAX_BYTES,
} from "@/shared/limits";
import {
  countCampaignAudience,
  type CampaignAudienceCountLimits,
} from "@/convex/communications/campaignDispatch";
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

async function campaignAudienceCount(
  t: TestConvexApp,
  { registrations, suppressed }: { registrations: string[]; suppressed: string[] },
  limits: CampaignAudienceCountLimits,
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

    return await countCampaignAudience(ctx, updated, limits);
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
    await campaignAudienceCount(
      t,
      {
        registrations: ["ana@example.com", "ana@example.com", "bo@example.com", "cy@example.com"],
        suppressed: ["ana@example.com", "elsewhere@example.com"],
      },
      { suppressionScan: 10, suppressedRegistrationReads: 10 },
    ),
  ).toBe(2);
});

test("the Campaign audience is the Registration total when the suppression list exceeds its scan bound", async () => {
  const t = convexTest(schema, modules);

  expect(
    await campaignAudienceCount(
      t,
      {
        registrations: ["ana@example.com", "bo@example.com", "cy@example.com"],
        suppressed: ["ana@example.com", "bo@example.com"],
      },
      { suppressionScan: 1, suppressedRegistrationReads: 10 },
    ),
  ).toBe(3);
});

test("the Campaign audience is the Registration total when more suppressed Registrations match than it may read", async () => {
  const t = convexTest(schema, modules);

  expect(
    await campaignAudienceCount(
      t,
      {
        registrations: ["ana@example.com", "bo@example.com", "cy@example.com"],
        suppressed: ["ana@example.com", "bo@example.com"],
      },
      { suppressionScan: 10, suppressedRegistrationReads: 1 },
    ),
  ).toBe(3);
});

test("(SUPPRESSION_SCAN_LIMIT + 1) × EMAIL_SUPPRESSION_MAX_BYTES and (SUPPRESSED_REGISTRATION_READ_LIMIT + 1) × REGISTRATION_MAX_BYTES each fit half of the 4 MiB read budget, itself half of Convex's 8 MiB", () => {
  expect({
    suppressionScan: SUPPRESSION_SCAN_LIMIT,
    suppressedRegistrationReads: SUPPRESSED_REGISTRATION_READ_LIMIT,
  }).toEqual({ suppressionScan: 1647, suppressedRegistrationReads: 11 });
  expect((SUPPRESSION_SCAN_LIMIT + 1) * EMAIL_SUPPRESSION_MAX_BYTES).toBeLessThanOrEqual(
    SUPPRESSION_SCAN_READ_BUDGET_BYTES,
  );
  expect((SUPPRESSED_REGISTRATION_READ_LIMIT + 1) * REGISTRATION_MAX_BYTES).toBeLessThanOrEqual(
    SUPPRESSED_REGISTRATION_READ_BUDGET_BYTES,
  );
  expect(SUPPRESSION_SCAN_READ_BUDGET_BYTES + SUPPRESSED_REGISTRATION_READ_BUDGET_BYTES).toBe(
    EMAIL_AUDIENCE_READ_BUDGET_BYTES,
  );
});

test("(WAITLIST_AUDIENCE_COUNT_LIMIT + 1) × WAITLIST_ENTRY_MAX_BYTES fits the 4 MiB read budget, half of Convex's 8 MiB", () => {
  expect(WAITLIST_AUDIENCE_COUNT_LIMIT).toBe(493);
  expect((WAITLIST_AUDIENCE_COUNT_LIMIT + 1) * WAITLIST_ENTRY_MAX_BYTES).toBeLessThanOrEqual(
    EMAIL_AUDIENCE_READ_BUDGET_BYTES,
  );
});
