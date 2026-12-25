/// <reference types="vite/client" />
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { personIndexFields } from "@/convex/lib/tablePages";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  insertRegistration,
  richTextDoc,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

/** Inserts an Event for the Organisation with one record for each query under test. */
async function insertEventRecords(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
) {
  const event = await insertEvent(ctx, { orgId });
  const { registration } = await insertRegistration(ctx, { event });
  const discountCode = await insertDiscountCode(ctx, { event });
  const base = { eventId: event._id, updatedAt: Date.now() };

  const waitlistEntry = await ctx.db.insert("waitlistEntries", {
    ...base,
    name: "Grace Hopper",
    email: "grace@example.com",
    ...personIndexFields("Grace Hopper", "grace@example.com"),
  });

  const participantField = await ctx.db.insert("participantFields", {
    ...base,
    key: "dietary",
    label: "Dietary requirements",
    type: "text",
    required: false,
    order: 0,
    optionAnswerCounts: {},
    optionsRevision: 0,
    answerCount: 0,
  });

  const campaign = await ctx.db.insert("emailCampaigns", {
    ...base,
    subject: "Venue details",
    fields: [],
    status: "sending",
    createdByUserId: userId,
    recipientCount: 0,
    batchesStarted: 0,
  });

  await ctx.db.insert("emailCampaignBodies", {
    campaignId: campaign,
    eventId: event._id,
    body: richTextDoc("Hello"),
  });

  return {
    event: event._id,
    registration: registration._id,
    discountCode: discountCode._id,
    waitlistEntry,
    participantField,
    campaign,
  };
}

type RecordIds = Awaited<ReturnType<typeof insertEventRecords>>;

async function setUp() {
  const t = convexTest(schema, modules);

  const { ids, otherOrgIds, subject } = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const otherOrg = await insertOrganization(ctx);

    return {
      ids: await insertEventRecords(ctx, org._id, user._id),
      otherOrgIds: await insertEventRecords(ctx, otherOrg._id, user._id),
      subject: user.subject,
    };
  });

  return { t, asAdmin: t.withIdentity({ subject }), ids, otherOrgIds };
}

type Caller = Pick<TestConvexApp, "query">;

const CHILD_READS: Array<{
  name: string;
  record: Exclude<keyof RecordIds, "event">;
  /** The id in the query's answer, or null when the query answers null. */
  foundId: (caller: Caller, ids: RecordIds) => Promise<string | null>;
  deleteRecord: (ctx: MutationCtx, ids: RecordIds) => Promise<void>;
}> = [
  {
    name: "getRegistration",
    record: "registration",
    foundId: async (caller, ids) => {
      const found = await caller.query(api.mcp.getRegistration, { id: ids.registration });

      return found && found.id;
    },
    deleteRecord: (ctx, ids) => ctx.db.delete("registrations", ids.registration),
  },
  {
    name: "participantFieldKeysForRegistration",
    record: "participantField",
    foundId: async (caller, ids) => {
      const found = await caller.query(api.mcp.participantFieldKeysForRegistration, {
        registrationId: ids.registration,
      });

      return found && itemAt(found, 0).id;
    },
    deleteRecord: (ctx, ids) => ctx.db.delete("registrations", ids.registration),
  },
  {
    name: "getWaitlistEntry",
    record: "waitlistEntry",
    foundId: async (caller, ids) => {
      const found = await caller.query(api.mcp.getWaitlistEntry, { id: ids.waitlistEntry });

      return found && found.id;
    },
    deleteRecord: (ctx, ids) => ctx.db.delete("waitlistEntries", ids.waitlistEntry),
  },
  {
    name: "getDiscountCode",
    record: "discountCode",
    foundId: async (caller, ids) => {
      const found = await caller.query(api.mcp.getDiscountCode, { id: ids.discountCode });

      return found && found.id;
    },
    deleteRecord: (ctx, ids) => ctx.db.delete("discountCodes", ids.discountCode),
  },
  {
    name: "getCampaign",
    record: "campaign",
    foundId: async (caller, ids) => {
      const found = await caller.query(api.mcp.getCampaign, { id: ids.campaign });

      return found && found.id;
    },
    deleteRecord: (ctx, ids) => ctx.db.delete("emailCampaigns", ids.campaign),
  },
  {
    name: "getParticipantField",
    record: "participantField",
    foundId: async (caller, ids) => {
      const found = await caller.query(api.mcp.getParticipantField, { id: ids.participantField });

      return found && found.id;
    },
    deleteRecord: (ctx, ids) => ctx.db.delete("participantFields", ids.participantField),
  },
];

test.each(CHILD_READS)("$name returns the record", async ({ record, foundId }) => {
  const { asAdmin, ids } = await setUp();

  expect(await foundId(asAdmin, ids)).toBe(ids[record]);
});

test.each(CHILD_READS)(
  "$name returns null for a missing record",
  async ({ foundId, deleteRecord }) => {
    const { t, asAdmin, ids } = await setUp();
    await t.run(async (ctx) => await deleteRecord(ctx, ids));

    expect(await foundId(asAdmin, ids)).toBeNull();
  },
);

test.each(CHILD_READS)("$name returns null for a missing Event", async ({ foundId }) => {
  const { t, asAdmin, ids } = await setUp();
  await t.run(async (ctx) => await ctx.db.delete("events", ids.event));

  expect(await foundId(asAdmin, ids)).toBeNull();
});

/** Another organisation's Event is the only one a caller of these queries cannot see: a hidden Draft reads as null, but every role allowed to call them also reads Drafts. */
test.each(CHILD_READS)("$name refuses an Event of another Organisation", async ({ foundId }) => {
  const { asAdmin, otherOrgIds } = await setUp();

  await expect(foundId(asAdmin, otherOrgIds)).rejects.toThrow(
    "You do not have access to this organisation",
  );
});
