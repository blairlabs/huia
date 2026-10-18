import { v } from "convex/values";
import { vOnEmailEventArgs, type EmailEvent } from "@convex-dev/resend";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { getEmailFromAddress, resend } from "./lib/resend";

// Recipients per batch. Each batch is one dispatch mutation (enumerate and
// insert pending deliveries), one Node action (render and enqueue), and one
// finishCampaignBatch mutation. Batches run one after another, so the campaign
// document has a single writer and takes one write per batch, not per
// delivery.
const DISPATCH_BATCH = 100;

type DeliveryStatus = Doc<"emailDeliveries">["status"];

// Statuses only move forward. Resend webhook events can arrive out of order
// (e.g. delivered before sent), so a lower-ranked event never overwrites a
// higher one.
const DELIVERY_STATUS_RANK: Record<DeliveryStatus, number> = {
  pending: 0,
  queued: 1,
  sent: 2,
  delivered: 3,
  bounced: 4,
  complained: 4,
  failed: 4,
  skipped: 4,
};

// Walks one page of the event's registrations, inserting a pending delivery
// for each subscribed participant and counting unsubscribed ones as skipped,
// then hands the page to the send action. The first invocation moves the
// campaign to "sending"; cancelScheduled only accepts "scheduled", so a
// cancel racing a dispatch that has started is rejected.
export const dispatch = internalMutation({
  args: {
    campaignId: v.id("emailCampaigns"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { campaignId, cursor }) => {
    const campaign = await ctx.db.get(campaignId);
    if (!campaign || campaign.status === "canceled") return;

    const now = Date.now();
    const page = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", campaign.eventId))
      .paginate({ numItems: DISPATCH_BATCH, cursor });

    const deliveryIds: Id<"emailDeliveries">[] = [];
    let skipped = 0;
    for (const reg of page.page) {
      if (reg.unsubscribedAt !== undefined) {
        skipped += 1;
        continue;
      }
      deliveryIds.push(
        await ctx.db.insert("emailDeliveries", {
          campaignId,
          eventId: campaign.eventId,
          registrationId: reg._id,
          toAddress: reg.attendeeEmail,
          status: "pending",
          updatedAt: now,
        }),
      );
    }

    await ctx.db.patch(campaignId, {
      ...(cursor === null ? { status: "sending" as const, dispatchFunctionId: undefined } : {}),
      recipientCount: campaign.recipientCount + deliveryIds.length,
      skippedCount: campaign.skippedCount + skipped,
      updatedAt: now,
    });

    const nextCursor = page.isDone ? null : page.continueCursor;
    if (deliveryIds.length === 0) {
      await continueOrFinish(ctx, campaignId, nextCursor);
      return;
    }
    await ctx.scheduler.runAfter(0, internal.communicationsSend.sendBatch, {
      campaignId,
      deliveryIds,
      nextCursor,
    });
  },
});

async function continueOrFinish(
  ctx: MutationCtx,
  campaignId: Id<"emailCampaigns">,
  nextCursor: string | null,
) {
  if (nextCursor !== null) {
    await ctx.scheduler.runAfter(0, internal.communicationsDispatch.dispatch, {
      campaignId,
      cursor: nextCursor,
    });
    return;
  }
  const now = Date.now();
  await ctx.db.patch(campaignId, { status: "sent", sentAt: now, updatedAt: now });
}

// Called by the send action once its batch is queued. Participants who
// unsubscribed between dispatch and send move from recipients to skipped.
export const finishCampaignBatch = internalMutation({
  args: {
    campaignId: v.id("emailCampaigns"),
    nextCursor: v.union(v.string(), v.null()),
    skipped: v.number(),
  },
  handler: async (ctx, { campaignId, nextCursor, skipped }) => {
    const campaign = await ctx.db.get(campaignId);
    if (!campaign) return;
    if (skipped > 0) {
      await ctx.db.patch(campaignId, {
        recipientCount: Math.max(0, campaign.recipientCount - skipped),
        skippedCount: campaign.skippedCount + skipped,
        updatedAt: Date.now(),
      });
    }
    await continueOrFinish(ctx, campaignId, nextCursor);
  },
});

// Everything the send action needs to render a batch, read in one query.
export const batchSendData = internalQuery({
  args: {
    campaignId: v.id("emailCampaigns"),
    deliveryIds: v.array(v.id("emailDeliveries")),
  },
  handler: async (ctx, { campaignId, deliveryIds }) => {
    const campaign = await ctx.db.get(campaignId);
    const event = campaign ? await ctx.db.get(campaign.eventId) : null;
    const org = event ? await ctx.db.get(event.orgId) : null;
    if (!campaign || !event || !org) return null;

    const recipients = [];
    for (const deliveryId of deliveryIds) {
      const delivery = await ctx.db.get(deliveryId);
      if (!delivery || delivery.status !== "pending") continue;
      const registration = await ctx.db.get(delivery.registrationId);
      if (!registration) continue;
      recipients.push({
        deliveryId,
        registration: {
          attendeeName: registration.attendeeName,
          attendeeEmail: registration.attendeeEmail,
          fieldValues: registration.fieldValues,
        },
        unsubscribeToken: registration.unsubscribeToken,
      });
    }

    return {
      channel: campaign.channel,
      subject: campaign.subject,
      body: campaign.body,
      fields: campaign.fields,
      eventName: event.name,
      contactEmail: event.contactEmail ?? null,
      orgName: org.name,
      recipients,
    };
  },
});

// Hands one rendered email to the Resend component. The unsubscribe re-check,
// the enqueue, and the status change happen in one transaction, so a
// participant who unsubscribed mid-campaign is never queued, and the pending
// guard plus the idempotency key mean a delivery is queued at most once.
export const enqueueDelivery = internalMutation({
  args: {
    deliveryId: v.id("emailDeliveries"),
    subject: v.string(),
    html: v.string(),
    replyTo: v.union(v.string(), v.null()),
    headers: v.array(v.object({ name: v.string(), value: v.string() })),
  },
  handler: async (ctx, args) => {
    const delivery = await ctx.db.get(args.deliveryId);
    if (!delivery || delivery.status !== "pending") return { kind: "done" as const };
    const now = Date.now();

    const registration = await ctx.db.get(delivery.registrationId);
    if (!registration) {
      await ctx.db.patch(delivery._id, {
        status: "failed",
        error: "Participant no longer registered",
        updatedAt: now,
      });
      return { kind: "done" as const };
    }
    if (registration.unsubscribedAt !== undefined) {
      await ctx.db.patch(delivery._id, { status: "skipped", updatedAt: now });
      return { kind: "skipped" as const };
    }

    const resendEmailId = await resend.sendEmail(ctx, {
      from: getEmailFromAddress(),
      to: delivery.toAddress,
      replyTo: args.replyTo ? [args.replyTo] : undefined,
      subject: args.subject,
      html: args.html,
      headers: args.headers,
      idempotencyKey: `campaign-delivery:${delivery._id}`,
    });
    await ctx.db.patch(delivery._id, { status: "queued", resendEmailId, updatedAt: now });
    return { kind: "done" as const };
  },
});

export const failDeliveries = internalMutation({
  args: { deliveryIds: v.array(v.id("emailDeliveries")), error: v.string() },
  handler: async (ctx, { deliveryIds, error }) => {
    const now = Date.now();
    for (const deliveryId of deliveryIds) {
      const delivery = await ctx.db.get(deliveryId);
      if (!delivery || delivery.status !== "pending") continue;
      await ctx.db.patch(deliveryId, { status: "failed", error, updatedAt: now });
    }
  },
});

function deliveryUpdateFromEvent(
  event: EmailEvent,
): { status: DeliveryStatus; error?: string } | null {
  switch (event.type) {
    case "email.sent":
      return { status: "sent" };
    case "email.delivered":
      return { status: "delivered" };
    case "email.bounced":
      return { status: "bounced", error: event.data.bounce.message };
    case "email.complained":
      return { status: "complained" };
    case "email.failed":
      return { status: "failed", error: event.data.failed.reason };
    default:
      return null;
  }
}

// Resend component `onEmailEvent` callback. Records webhook outcomes on the
// matching campaign delivery; events for other email (confirmations) have no
// delivery and are ignored. Touches only the delivery row, never the campaign.
export const handleEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  handler: async (ctx, { id, event }) => {
    const update = deliveryUpdateFromEvent(event);
    if (!update) return;
    const delivery = await ctx.db
      .query("emailDeliveries")
      .withIndex("by_resend_email_id", (q) => q.eq("resendEmailId", id))
      .unique();
    if (!delivery) return;
    if (DELIVERY_STATUS_RANK[update.status] <= DELIVERY_STATUS_RANK[delivery.status]) return;
    await ctx.db.patch(delivery._id, {
      status: update.status,
      error: update.error,
      updatedAt: Date.now(),
    });
  },
});
