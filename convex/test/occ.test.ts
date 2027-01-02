/// <reference types="vite/client" />
import type { TestConvex } from "convex-test";
import { expect, test } from "vite-plus/test";
import schema from "@/convex/schema";
import type { MutationCtx } from "@/convex/_generated/server";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
} from "@/convex/test/huiaFixtures.testHelper";
import { conflictingWrites, recordDatabaseAccess } from "@/convex/test/occ.testHelper";
import type { DatabaseAccess } from "@/convex/test/occ.testHelper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

async function recordTransaction(
  t: TestConvex<typeof schema>,
  transaction: (ctx: MutationCtx) => Promise<void>,
): Promise<DatabaseAccess> {
  return await t.run(async (ctx) => {
    const recording = recordDatabaseAccess(ctx);
    await transaction(recording.ctx);

    return recording.access;
  });
}

test("a write conflicts with a read of its document or of an index range it enters or leaves", async () => {
  const t = convexTest(schema, modules);

  const { scheduledId, otherId } = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const { user } = await insertAdmin(ctx, org._id);

    const campaign = {
      eventId: event._id,
      subject: "Update",
      fields: [],
      createdByUserId: user._id,
      recipientCount: 0,
      dispatchedCount: 0,
      batchesStarted: 0,
      updatedAt: 1,
    };

    return {
      scheduledId: await ctx.db.insert("emailCampaigns", { ...campaign, status: "scheduled" }),
      otherId: await ctx.db.insert("emailCampaigns", { ...campaign, status: "canceled" }),
    };
  });

  const reader = await recordTransaction(t, async (ctx) => {
    await ctx.db.get("emailCampaigns", scheduledId);

    await ctx.db
      .query("emailCampaigns")
      .withIndex("by_status_and_updated_at", (q) => q.eq("status", "sending").lt("updatedAt", 10))
      .take(10);
  });

  const touchesReadDocument = await recordTransaction(t, async (ctx) => {
    await ctx.db.patch("emailCampaigns", scheduledId, { subject: "Changed" });
  });

  const entersRange = await recordTransaction(t, async (ctx) => {
    await ctx.db.patch("emailCampaigns", otherId, { status: "sending" });
  });

  const leavesRange = await recordTransaction(t, async (ctx) => {
    await ctx.db.patch("emailCampaigns", otherId, { updatedAt: 20 });
  });

  const outsideRange = await recordTransaction(t, async (ctx) => {
    await ctx.db.patch("emailCampaigns", otherId, { status: "sent" });
  });

  expect(conflictingWrites(reader, touchesReadDocument)).toHaveLength(1);
  expect(conflictingWrites(reader, entersRange)).toHaveLength(1);
  expect(conflictingWrites(reader, leavesRange)).toHaveLength(1);
  expect(conflictingWrites(reader, outsideRange)).toEqual([]);
});
