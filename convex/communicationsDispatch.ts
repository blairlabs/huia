import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { ensureUnsubscribeToken } from "./lib/registrations";

// Recipients enumerated per transaction. Kept modest so each dispatch invocation
// stays well within Convex's per-mutation read/write limits; more pages continue
// via self-rescheduling (the batch pattern used by the cascade-delete flows).
const DISPATCH_BATCH = 100;

// Channel-agnostic fan-out: walk the event's registrations, insert a pending
// delivery for each subscribed attendee and schedule its send, skipping anyone
// who has unsubscribed. Self-reschedules until every recipient is enumerated.
export const dispatch = internalMutation({
  args: {
    campaignId: v.id("emailCampaigns"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { campaignId, cursor }) => {
    const campaign = await ctx.db.get(campaignId);
    if (!campaign || campaign.status === "canceled") return;

    const now = Date.now();
    if (cursor === null) {
      // Reset for a fresh run so a re-send starts from clean counters.
      await ctx.db.patch(campaignId, {
        status: "sending",
        dispatchComplete: false,
        dispatchFunctionId: undefined,
        recipientCount: 0,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        sentAt: undefined,
        updatedAt: now,
      });
    }

    const page = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", campaign.eventId))
      .paginate({ numItems: DISPATCH_BATCH, cursor });

    let recipients = 0;
    let skipped = 0;
    for (const reg of page.page) {
      if (reg.unsubscribedAt !== undefined) {
        skipped += 1;
        continue;
      }
      await ensureUnsubscribeToken(ctx, reg);
      const deliveryId = await ctx.db.insert("emailDeliveries", {
        campaignId,
        eventId: campaign.eventId,
        registrationId: reg._id,
        toAddress: reg.attendeeEmail,
        status: "pending",
        attempt: 0,
        updatedAt: now,
      });
      recipients += 1;
      await ctx.scheduler.runAfter(0, internal.communicationsSend.sendOne, { deliveryId });
    }

    const afterInsert = await ctx.db.get(campaignId);
    if (!afterInsert) return;
    await ctx.db.patch(campaignId, {
      recipientCount: afterInsert.recipientCount + recipients,
      skippedCount: afterInsert.skippedCount + skipped,
      updatedAt: now,
    });

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.communicationsDispatch.dispatch, {
        campaignId,
        cursor: page.continueCursor,
      });
      return;
    }

    // All recipients enumerated. Mark dispatch complete; settle to "sent" now if
    // there were no recipients, or if every send already resolved mid-dispatch.
    const settled = await ctx.db.get(campaignId);
    if (!settled) return;
    const allResolved = settled.sentCount + settled.failedCount >= settled.recipientCount;
    if (settled.recipientCount === 0 || allResolved) {
      await ctx.db.patch(campaignId, {
        status: "sent",
        dispatchComplete: true,
        sentAt: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch(campaignId, { dispatchComplete: true, updatedAt: now });
    }
  },
});

export const ensureRegistrationUnsubscribeToken = internalMutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const registration = await ctx.db.get(registrationId);
    if (!registration) return null;
    return await ensureUnsubscribeToken(ctx, registration);
  },
});

// Records the terminal outcome of a single send and rolls up campaign counters.
// The pending guard makes this idempotent so a delivery is counted once.
export const markDelivery = internalMutation({
  args: {
    deliveryId: v.id("emailDeliveries"),
    status: v.union(v.literal("sent"), v.literal("failed"), v.literal("skipped")),
    error: v.optional(v.string()),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, { deliveryId, status, error, attempt }) => {
    const delivery = await ctx.db.get(deliveryId);
    if (!delivery || delivery.status !== "pending") return;

    const now = Date.now();
    await ctx.db.patch(deliveryId, {
      status,
      error,
      attempt: attempt ?? delivery.attempt,
      sentAt: status === "sent" ? now : undefined,
      updatedAt: now,
    });

    const campaign = await ctx.db.get(delivery.campaignId);
    if (!campaign) return;
    const sentCount = campaign.sentCount + (status === "sent" ? 1 : 0);
    const failedCount = campaign.failedCount + (status === "failed" ? 1 : 0);
    const skippedCount = campaign.skippedCount + (status === "skipped" ? 1 : 0);
    // Mid-flight unsubscribes drop out of recipientCount so sent+failed still
    // settles the campaign. Dispatch-time skips never created a delivery.
    const recipientCount =
      status === "skipped" ? Math.max(0, campaign.recipientCount - 1) : campaign.recipientCount;
    const done = sentCount + failedCount >= recipientCount;
    const shouldSettle =
      campaign.dispatchComplete === true && campaign.status === "sending" && done;
    await ctx.db.patch(delivery.campaignId, {
      sentCount,
      failedCount,
      skippedCount,
      recipientCount,
      updatedAt: now,
      ...(shouldSettle ? { status: "sent" as const, sentAt: now } : {}),
    });
  },
});
