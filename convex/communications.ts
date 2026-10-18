import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireOwner, requireUser } from "./lib/auth";
import { getEventWithMembership } from "./lib/events";
import { isPublicEventStatus } from "./lib/eventStatus";
import { LIST_LIMIT, MAX_CAMPAIGN_SCHEDULE_AHEAD_MS } from "./lib/limits";
import { resend } from "./lib/resend";
import { availableVariables } from "./lib/templateVariables";
import { deliveryStatus } from "./schema";

const SUBJECT_MAX = 200;
const BODY_MAX = 10_000;

// Delivery outcomes surfaced as counts on the campaign page. Counted by reading
// the by_campaign_and_status index up to a cap, so the campaign document never
// takes a write per delivery. Problems are rare, so the reads stay small.
const PROBLEM_STATUSES = ["failed", "bounced", "complained"] as const;
const PROBLEM_COUNT_CAP = 100;

// Only organisation owners may send, schedule, or cancel campaign email;
// members can view.
async function requireEventOwner(ctx: MutationCtx, eventId: Id<"events">): Promise<Doc<"events">> {
  const event = await ctx.db.get(eventId);
  if (!event) throw new ConvexError("Event not found");
  await requireOwner(ctx, event.orgId);
  return event;
}

async function getCampaignForEvent(
  ctx: QueryCtx,
  eventId: Id<"events">,
  campaignId: Id<"emailCampaigns">,
): Promise<Doc<"emailCampaigns"> | null> {
  const event = await getEventWithMembership(ctx, eventId);
  if (!event) return null;
  const campaign = await ctx.db.get(campaignId);
  if (!campaign || campaign.eventId !== eventId) return null;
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
    const campaign = await getCampaignForEvent(ctx, eventId, campaignId);
    return campaign ? { subject: campaign.subject } : null;
  },
});

export const getCampaign = query({
  args: { eventId: v.id("events"), campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { eventId, campaignId }) => {
    const campaign = await getCampaignForEvent(ctx, eventId, campaignId);
    if (!campaign) return null;

    const problemCounts = await Promise.all(
      PROBLEM_STATUSES.map(async (status) => {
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

// The Resend component gives up on an email after its retries without emitting
// a webhook event, so a delivery can stay "queued" after the send failed. Read
// the component's status for queued rows so the list shows the failure.
async function queuedSendFailure(
  ctx: QueryCtx,
  delivery: Doc<"emailDeliveries">,
): Promise<string | null> {
  if (delivery.status !== "queued" || !delivery.resendEmailId) return null;
  const emailStatus = await resend.status(ctx, delivery.resendEmailId);
  if (emailStatus?.status !== "failed") return null;
  return emailStatus.errorMessage ?? "Send failed";
}

// Paginated so organisers can page through every delivery; the optional
// status filter uses the by_campaign_and_status index to find failures.
export const listDeliveries = query({
  args: {
    eventId: v.id("events"),
    campaignId: v.id("emailCampaigns"),
    status: v.optional(deliveryStatus),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, campaignId, status, paginationOpts }) => {
    const campaign = await getCampaignForEvent(ctx, eventId, campaignId);
    if (!campaign) return { page: [], isDone: true, continueCursor: "" };

    const page = await ctx.db
      .query("emailDeliveries")
      .withIndex("by_campaign_and_status", (q) =>
        status === undefined
          ? q.eq("campaignId", campaignId)
          : q.eq("campaignId", campaignId).eq("status", status),
      )
      .order("desc")
      .paginate(paginationOpts);

    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (delivery) => {
          const registration = await ctx.db.get(delivery.registrationId);
          const sendFailure = await queuedSendFailure(ctx, delivery);
          return {
            _id: delivery._id,
            toAddress: delivery.toAddress,
            participantName: registration?.attendeeName ?? null,
            status: sendFailure === null ? delivery.status : ("failed" as const),
            error: sendFailure ?? delivery.error ?? null,
          };
        }),
      ),
    };
  },
});

// Variables an organiser can insert and the current count of participants who will
// actually receive the email (registered minus unsubscribed).
export const composeData = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);
    if (!event) return null;
    const fields = await activeParticipantFields(ctx, eventId);
    return {
      variables: availableVariables(fields),
      recipientCount: Math.max(0, event.registeredCount - event.unsubscribedCount),
      canSend: isPublicEventStatus(event.status),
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
    const event = await requireEventOwner(ctx, args.eventId);
    // Drafts are organiser-only; an event can't return to draft, so checking
    // here covers scheduled sends too.
    if (!isPublicEventStatus(event.status)) {
      throw new ConvexError("Publish the event before emailing participants");
    }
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
    if (
      args.scheduledFor !== undefined &&
      args.scheduledFor > now + MAX_CAMPAIGN_SCHEDULE_AHEAD_MS
    ) {
      throw new ConvexError("Emails can be scheduled at most one year ahead");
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
      recipientCount: 0,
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
    const campaign = await ctx.db.get(campaignId);
    if (!campaign) throw new ConvexError("Email not found");
    await requireEventOwner(ctx, campaign.eventId);
    // Dispatch moves the campaign to "sending" in its first mutation, so a
    // cancel that loses the race to a started dispatch is rejected here.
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
