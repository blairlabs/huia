import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import {
  eventUnsubscribedCount,
  getEventWithMembership,
  requireEventWithMembership,
} from "./lib/events";
import { LIST_LIMIT } from "./lib/limits";
import { availableVariables } from "./lib/templateVariables";

const SUBJECT_MAX = 200;
const BODY_MAX = 10_000;

// Load a campaign and authorise the caller as a member of its organisation.
async function requireCampaignWithMembership(
  ctx: QueryCtx | MutationCtx,
  campaignId: Id<"emailCampaigns">,
): Promise<Doc<"emailCampaigns">> {
  const campaign = await ctx.db.get(campaignId);
  if (!campaign) throw new ConvexError("Email not found");
  await requireEventWithMembership(ctx, campaign.eventId);
  return campaign;
}

async function activeParticipantFields(ctx: QueryCtx | MutationCtx, eventId: Id<"events">) {
  return (
    await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect()
  ).filter((field) => field.archivedAt === undefined);
}

function validateContent(subject: string, body: string): { subject: string; body: string } {
  const trimmedSubject = subject.trim();
  const trimmedBody = body.trim();
  if (!trimmedSubject) throw new ConvexError("A subject is required");
  if (!trimmedBody) throw new ConvexError("A message is required");
  if (trimmedSubject.length > SUBJECT_MAX) {
    throw new ConvexError(`Subject must be ${SUBJECT_MAX} characters or fewer`);
  }
  if (trimmedBody.length > BODY_MAX) {
    throw new ConvexError(`Message must be ${BODY_MAX} characters or fewer`);
  }
  return { subject: trimmedSubject, body: trimmedBody };
}

function cappedList<T>(rows: T[]): { items: T[]; hasMore: boolean } {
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
    const event = await getEventWithMembership(ctx, eventId);
    if (!event) return null;
    const campaign = await ctx.db.get(campaignId);
    if (!campaign || campaign.eventId !== eventId) return null;

    return { subject: campaign.subject };
  },
});

export const getCampaign = query({
  args: { eventId: v.id("events"), campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { eventId, campaignId }) => {
    const event = await getEventWithMembership(ctx, eventId);
    if (!event) return null;
    const campaign = await ctx.db.get(campaignId);
    if (!campaign || campaign.eventId !== eventId) return null;

    const deliveryRows = await ctx.db
      .query("emailDeliveries")
      .withIndex("by_campaign", (q) => q.eq("campaignId", campaignId))
      .order("desc")
      .take(LIST_LIMIT + 1);
    const { items: deliveries, hasMore } = cappedList(deliveryRows);

    const rows = await Promise.all(
      deliveries.map(async (delivery) => {
        const registration = await ctx.db.get(delivery.registrationId);
        return {
          _id: delivery._id,
          toAddress: delivery.toAddress,
          attendeeName: registration?.attendeeName ?? null,
          status: delivery.status,
          error: delivery.error ?? null,
          sentAt: delivery.sentAt ?? null,
        };
      }),
    );

    return { campaign, deliveries: rows, hasMore };
  },
});

// Variables an organiser can insert and the current count of attendees who will
// actually receive the email (registered minus unsubscribed).
export const composeData = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);
    if (!event) return null;
    const fields = await activeParticipantFields(ctx, eventId);
    return {
      variables: availableVariables(fields),
      recipientCount: Math.max(0, event.registeredCount - eventUnsubscribedCount(event)),
    };
  },
});

export const listUnsubscribed = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);
    if (!event) return { items: [], hasMore: false };
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_event_and_unsubscribed_at", (q) =>
        q.eq("eventId", eventId).gt("unsubscribedAt", 0),
      )
      .order("desc")
      .take(LIST_LIMIT + 1);
    return cappedList(
      registrations.map((reg) => ({
        _id: reg._id,
        attendeeName: reg.attendeeName,
        attendeeEmail: reg.attendeeEmail,
        unsubscribedAt: reg.unsubscribedAt ?? null,
      })),
    );
  },
});

// Compose an email and either send it immediately or schedule it. A scheduled
// send stores the scheduled dispatch id so it can be cancelled.
export const createAndSend = mutation({
  args: {
    eventId: v.id("events"),
    subject: v.string(),
    body: v.string(),
    scheduledFor: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireEventWithMembership(ctx, args.eventId);
    const user = await requireUser(ctx);
    const { subject, body } = validateContent(args.subject, args.body);

    const fields = (await activeParticipantFields(ctx, args.eventId)).map((field) => ({
      _id: field._id,
      key: field.key,
      label: field.label,
    }));

    const now = Date.now();
    const isScheduled = args.scheduledFor !== undefined && args.scheduledFor > now;
    if (args.scheduledFor !== undefined && args.scheduledFor <= now) {
      throw new ConvexError("Scheduled time must be in the future");
    }

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: args.eventId,
      channel: "email",
      subject,
      body,
      fields,
      status: isScheduled ? "scheduled" : "sending",
      scheduledFor: isScheduled ? args.scheduledFor : undefined,
      createdByUserId: user._id,
      dispatchComplete: false,
      recipientCount: 0,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      updatedAt: now,
    });

    if (isScheduled && args.scheduledFor !== undefined) {
      const dispatchFunctionId = await ctx.scheduler.runAt(
        args.scheduledFor,
        internal.communicationsDispatch.dispatch,
        { campaignId, cursor: null },
      );
      await ctx.db.patch(campaignId, { dispatchFunctionId });
    } else {
      await ctx.scheduler.runAfter(0, internal.communicationsDispatch.dispatch, {
        campaignId,
        cursor: null,
      });
    }

    return campaignId;
  },
});

export const cancelScheduled = mutation({
  args: { campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { campaignId }) => {
    const campaign = await requireCampaignWithMembership(ctx, campaignId);
    if (campaign.status !== "scheduled") {
      throw new ConvexError("Only scheduled emails can be cancelled");
    }
    if (campaign.dispatchFunctionId) {
      await ctx.scheduler.cancel(campaign.dispatchFunctionId);
    }
    await ctx.db.patch(campaignId, {
      status: "canceled",
      dispatchFunctionId: undefined,
      updatedAt: Date.now(),
    });
  },
});
