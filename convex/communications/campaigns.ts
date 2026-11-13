import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internal } from "../_generated/api";
import { mutation, query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireAdmin, requireUser } from "../lib/auth";
import { getEventWithMembership } from "../lib/events";
import { isPublicEventStatus } from "@/shared/event-status";
import { listActiveParticipantFields } from "../lib/participantFields";
import { LIST_LIMIT } from "@/shared/limits";
import { createCampaignArgs } from "@/shared/campaigns";
import { zMutation } from "../lib/zodMutations";
import { availableVariables } from "@/shared/template-variables";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "../notifications/notificationTriggers";
import { deliveryStatus } from "../schema";
import { PROBLEM_DELIVERY_STATUSES } from "@/shared/delivery-status";
import { applyCampaignEvent, campaignStatusForState, deriveCampaignState } from "./campaignState";

const PROBLEM_COUNT_CAP = 100;

async function requireEventAdmin(ctx: MutationCtx, eventId: Id<"events">): Promise<Doc<"events">> {
  const event = await ctx.db.get("events", eventId);

  if (!event) throw new ConvexError("Event not found");
  await requireAdmin(ctx, event.orgId);

  return event;
}

async function getCampaignForEventWithMembership(
  ctx: QueryCtx,
  eventId: Id<"events">,
  campaignId: Id<"emailCampaigns">,
): Promise<Doc<"emailCampaigns"> | null> {
  const event = await getEventWithMembership(ctx, eventId);

  if (!event) return null;
  const campaign = await ctx.db.get("emailCampaigns", campaignId);

  if (!campaign || campaign.eventId !== eventId) return null;

  return campaign;
}

function cappedList<T>(rows: T[]) {
  const hasMore = rows.length > LIST_LIMIT;

  return { items: hasMore ? rows.slice(0, LIST_LIMIT) : rows, hasMore };
}

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return { items: [], hasMore: false };

    const rows = await ctx.db
      .query("emailCampaigns")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(LIST_LIMIT + 1);

    return cappedList(rows);
  },
});

export const getCampaignBreadcrumb = query({
  args: { eventId: v.id("events"), campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { eventId, campaignId }) => {
    const campaign = await getCampaignForEventWithMembership(ctx, eventId, campaignId);

    return campaign ? { subject: campaign.subject } : null;
  },
});

export const getCampaign = query({
  args: { eventId: v.id("events"), campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { eventId, campaignId }) => {
    const campaign = await getCampaignForEventWithMembership(ctx, eventId, campaignId);

    if (!campaign) return null;

    const problemCounts = await Promise.all(
      PROBLEM_DELIVERY_STATUSES.map(async (status) => {
        const rows = await ctx.db
          .query("emailDeliveries")
          .withIndex("by_campaign_and_status", (q) =>
            q.eq("campaignId", campaignId).eq("status", status),
          )
          .take(PROBLEM_COUNT_CAP + 1);

        return rows.length;
      }),
    );

    const problems = problemCounts.reduce((sum, count) => sum + count, 0);

    return {
      campaign,
      problemCount: Math.min(problems, PROBLEM_COUNT_CAP),
      problemCountCapped: problems > PROBLEM_COUNT_CAP,
    };
  },
});

export const listDeliveries = query({
  args: {
    eventId: v.id("events"),
    campaignId: v.id("emailCampaigns"),
    status: v.optional(deliveryStatus),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, campaignId, status, paginationOpts }) => {
    const campaign = await getCampaignForEventWithMembership(ctx, eventId, campaignId);

    if (!campaign) return { page: [], isDone: true, continueCursor: "" };

    const deliveries =
      status === undefined
        ? ctx.db
            .query("emailDeliveries")
            .withIndex("by_campaign", (q) => q.eq("campaignId", campaignId))
        : ctx.db
            .query("emailDeliveries")
            .withIndex("by_campaign_and_status", (q) =>
              q.eq("campaignId", campaignId).eq("status", status),
            );

    const page = await deliveries.order("desc").paginate(paginationOpts);

    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (delivery) => {
          const registration = await ctx.db.get("registrations", delivery.registrationId);

          return {
            _id: delivery._id,
            toAddress: delivery.toAddress,
            participantName: registration?.attendeeName ?? null,
            status: delivery.status,
            error: delivery.error ?? null,
          };
        }),
      ),
    };
  },
});

export const composeData = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;
    const fields = await listActiveParticipantFields(ctx, eventId);

    return {
      variables: availableVariables(fields),
      recipientCount: event.registeredCount,
      canSend: isPublicEventStatus(event.status),
    };
  },
});

export const createAndSend = zMutation({
  args: createCampaignArgs,
  handler: async (ctx, args) => {
    const event = await requireEventAdmin(ctx, args.eventId);

    if (!isPublicEventStatus(event.status)) {
      throw new ConvexError("Publish the event before emailing participants");
    }

    const user = await requireUser(ctx);
    const { subject, body } = args;

    const fields = (await listActiveParticipantFields(ctx, args.eventId)).map((field) => ({
      _id: field._id,
      key: field.key,
      label: field.label,
    }));

    const now = Date.now();
    const isScheduled = args.scheduledFor !== undefined;
    const initialState = applyCampaignEvent(null, isScheduled ? "schedule" : "send-now");

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: args.eventId,
      subject,
      body,
      fields,
      status: campaignStatusForState(initialState),
      scheduledFor: isScheduled ? args.scheduledFor : undefined,
      createdByUserId: user._id,
      recipientCount: 0,
      batchesStarted: 0,
      updatedAt: now,
    });

    if (isScheduled && args.scheduledFor !== undefined) {
      const dispatchFunctionId = await ctx.scheduler.runAt(
        args.scheduledFor,
        internal.communications.campaignDispatch.dispatch,
        { campaignId, cursor: null },
      );

      await ctx.db.patch("emailCampaigns", campaignId, { dispatchFunctionId });

      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "campaign.scheduled",
        event,
        campaign: { subject, recipientCount: 0 },
        url: eventDashboardUrl(event._id, "communications"),
      });
    } else {
      await ctx.scheduler.runAfter(0, internal.communications.campaignDispatch.dispatch, {
        campaignId,
        cursor: null,
      });
    }

    return campaignId;
  },
});

export const sendScheduledNow = mutation({
  args: { campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { campaignId }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign) throw new ConvexError("Email not found");
    await requireEventAdmin(ctx, campaign.eventId);

    const nextState = applyCampaignEvent(deriveCampaignState(campaign), "send-now");

    if (campaign.dispatchFunctionId) {
      await ctx.scheduler.cancel(campaign.dispatchFunctionId);
    }

    await ctx.db.patch("emailCampaigns", campaignId, {
      status: campaignStatusForState(nextState),
      scheduledFor: undefined,
      dispatchFunctionId: undefined,
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.communications.campaignDispatch.dispatch, {
      campaignId,
      cursor: null,
    });
  },
});

export const cancelScheduled = mutation({
  args: { campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { campaignId }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign) throw new ConvexError("Email not found");
    await requireEventAdmin(ctx, campaign.eventId);

    const nextState = applyCampaignEvent(deriveCampaignState(campaign), "cancel");

    if (campaign.dispatchFunctionId) {
      await ctx.scheduler.cancel(campaign.dispatchFunctionId);
    }

    await ctx.db.patch("emailCampaigns", campaignId, {
      status: campaignStatusForState(nextState),
      dispatchFunctionId: undefined,
      updatedAt: Date.now(),
    });
  },
});
