import { countRegistrations } from "@/shared/seats";
import { ConvexError, v } from "convex/values";
import { Match, Result } from "effect";
import { paginationOptsValidator } from "convex/server";
import { paginator } from "convex-helpers/server/pagination";
import { zodToConvex } from "convex-helpers/server/zod4";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { QueryCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import { emailBrandFor, emailBrandValidator } from "@/convex/lib/emailBrand";
import { findEmailSuppression } from "@/convex/lib/emailSuppressions";
import { getEventWithMembership, requireEventWithMembership } from "@/convex/lib/events";
import { memberMutation, memberQuery, zMemberMutation } from "@/convex/lib/functions";
import { assertTablePageSize, paginateToExactEnd } from "@/convex/lib/tablePages";
import schema from "@/convex/schema";
import { isPublicEventStatus } from "@/shared/event-status";
import { listActiveParticipantFields } from "@/convex/lib/participantFields";
import { richTextContentSchema } from "@/shared/rich-text";
import { validationError } from "@/convex/lib/zodMutations";
import { LIST_LIMIT } from "@/shared/limits";
import { campaignBodyError, createCampaignArgs } from "@/shared/campaigns";
import { sortOrderSchema } from "@/shared/table-page";
import { availableVariables } from "@/shared/template-variables";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { deliveryStatus, emailSuppressionReason } from "@/convex/tables/communications";
import { PROBLEM_DELIVERY_STATUSES } from "@/shared/delivery-status";
import {
  countCampaignAudience,
  requestCampaignChange,
} from "@/convex/communications/campaignDispatch";
import { initialCampaignState } from "@/convex/communications/campaignState";

const PROBLEM_COUNT_CAP = 100;
const TEST_SEND_LIMIT = 5;
const TEST_SEND_WINDOW_MS = 10 * 60 * 1000;
const TEST_SEND_PRUNE_BATCH = 10;

async function getCampaignForEventWithMembership(
  ctx: QueryCtx & Pick<MemberContext, "org" | "can">,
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

function campaignSummary(campaign: Doc<"emailCampaigns">) {
  return {
    _id: campaign._id,
    _creationTime: campaign._creationTime,
    subject: campaign.subject,
    status: campaign.status,
    recipientCount: campaign.recipientCount,
    scheduledFor: campaign.scheduledFor,
    sentAt: campaign.sentAt,
  };
}

/** Load a Campaign's rich-text body and a capped count of problem deliveries (`PROBLEM_DELIVERY_STATUSES`), returning `null` if the body row is missing. */
export async function loadCampaignDetail(ctx: QueryCtx, campaign: Doc<"emailCampaigns">) {
  const bodyRow = await ctx.db
    .query("emailCampaignBodies")
    .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
    .unique();

  if (!bodyRow) return null;

  const problemCounts = await Promise.all(
    PROBLEM_DELIVERY_STATUSES.map(async (status) => {
      const rows = await ctx.db
        .query("emailDeliveries")
        .withIndex("by_campaign_and_status", (q) =>
          q.eq("campaignId", campaign._id).eq("status", status),
        )
        .take(PROBLEM_COUNT_CAP + 1);

      return rows.length;
    }),
  );

  const problems = problemCounts.reduce((sum, count) => sum + count, 0);

  return {
    campaign: { ...campaign, body: bodyRow.body },
    problemCount: Math.min(problems, PROBLEM_COUNT_CAP),
    problemCountCapped: problems > PROBLEM_COUNT_CAP,
  };
}

/** List recent Campaigns for an Event in reverse chronological order, capped at `LIST_LIMIT`, or an empty list if the Event is inaccessible. */
export const listForEvent = memberQuery({
  permission: "campaigns:manage",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return { items: [], hasMore: false };

    const rows = await ctx.db
      .query("emailCampaigns")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(LIST_LIMIT + 1);

    const capped = cappedList(rows);

    return {
      hasMore: capped.hasMore,
      items: capped.items.map(campaignSummary),
    };
  },
});

/** Paginate Campaigns for an Event in the requested sort order with exact page sizing. */
export const listPage = memberQuery({
  permission: "campaigns:manage",
  args: {
    eventId: v.id("events"),
    order: zodToConvex(sortOrderSchema),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, order, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);

    const result = await paginateToExactEnd(
      (opts) =>
        paginator(ctx.db, schema)
          .query("emailCampaigns")
          .withIndex("by_event", (q) => q.eq("eventId", eventId))
          .order(order)
          .paginate(opts),
      paginationOpts,
    );

    return { ...result, page: result.page.map(campaignSummary) };
  },
});

/** Return the Campaign subject for breadcrumb navigation, or `null` if the Event or Campaign is missing. */
export const getCampaignBreadcrumb = memberQuery({
  permission: "campaigns:manage",
  args: { eventId: v.id("events"), campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { eventId, campaignId }) => {
    const campaign = await getCampaignForEventWithMembership(ctx, eventId, campaignId);

    return campaign ? { subject: campaign.subject } : null;
  },
});

/** Fetch a single Campaign with its body and problem-delivery summary, or `null` if not found under the Event. */
export const getCampaign = memberQuery({
  permission: "campaigns:manage",
  args: { eventId: v.id("events"), campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { eventId, campaignId }) => {
    const campaign = await getCampaignForEventWithMembership(ctx, eventId, campaignId);

    if (!campaign) return null;

    return await loadCampaignDetail(ctx, campaign);
  },
});

/** Paginate Campaign email deliveries for an Event, optionally filtered by delivery status, enriched with each Participant's current name. */
export const listDeliveries = memberQuery({
  permission: "campaigns:manage",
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

/** Return available template variables, Registration count, and whether the Event status allows sending Campaigns (`null` if inaccessible). */
export const composeData = memberQuery({
  permission: "campaigns:manage",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;
    const fields = await listActiveParticipantFields(ctx, eventId);

    return {
      variables: availableVariables(fields),
      recipientCount: countRegistrations(event),
      canSend: isPublicEventStatus(event.status),
    };
  },
});

/** Create a Campaign for a public (non-Draft) Event and either schedule or immediately enqueue dispatch, returning the Campaign ID and estimated recipient count (0 when scheduled). */
export const createAndSend = zMemberMutation({
  permission: "campaigns:manage",
  audit: { action: "Created campaign", table: "emailCampaigns" },
  args: createCampaignArgs.extend({ body: richTextContentSchema }),
  handler: async (ctx, args) => {
    const event = await requireEventWithMembership(ctx, args.eventId);

    if (!isPublicEventStatus(event.status)) {
      throw new ConvexError("Publish the event before emailing participants");
    }

    const bodyError = campaignBodyError(args.body);

    if (bodyError) throw validationError(["body"], bodyError);

    const { subject, body } = args;

    const fields = (await listActiveParticipantFields(ctx, args.eventId)).map((field) => ({
      _id: field._id,
      key: field.key,
      label: field.label,
    }));

    const now = Date.now();
    const isScheduled = args.scheduledFor !== undefined;

    const emailsQueued = isScheduled ? 0 : await countCampaignAudience(ctx, event);

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: args.eventId,
      subject,
      fields,
      status: initialCampaignState(isScheduled).kind,
      scheduledFor: isScheduled ? args.scheduledFor : undefined,
      createdByUserId: ctx.user._id,
      recipientCount: emailsQueued,
      dispatchedCount: 0,
      batchesStarted: 0,
      updatedAt: now,
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId,
      eventId: args.eventId,
      body,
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

    return { campaignId, emailsQueued };
  },
});

const prepareTestSendResultValidator = v.union(
  v.object({ kind: v.literal("event-not-found") }),
  v.object({ kind: v.literal("event-not-public") }),
  v.object({ kind: v.literal("suppressed"), reason: emailSuppressionReason }),
  v.object({ kind: v.literal("rate-limited") }),
  v.object({ kind: v.literal("org-missing") }),
  v.object({
    kind: v.literal("ready"),
    eventName: v.string(),
    contactEmail: v.union(v.string(), v.null()),
    brand: emailBrandValidator,
    fields: v.array(v.object({ key: v.string(), label: v.string() })),
  }),
);

/** Check the Event's public status and Organisation, address suppression, and per-user rate limits, then record the test send and return branding and Participant Field metadata. A retry with a `testId` already recorded for this Event spends no further rate-limit slot. */
export const prepareTestSend = internalMutation({
  args: {
    eventId: v.id("events"),
    orgId: v.id("organizations"),
    userId: v.id("users"),
    toAddress: v.string(),
    testId: v.string(),
  },
  returns: prepareTestSendResultValidator,
  handler: async (ctx, { eventId, orgId, userId, toAddress, testId }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event || event.orgId !== orgId) {
      return { kind: "event-not-found" as const };
    }

    if (!isPublicEventStatus(event.status)) {
      return { kind: "event-not-public" as const };
    }

    const suppression = await findEmailSuppression(ctx, toAddress);

    if (suppression) {
      return { kind: "suppressed" as const, reason: suppression.reason };
    }

    const now = Date.now();
    const windowStart = now - TEST_SEND_WINDOW_MS;

    const retried = await ctx.db
      .query("campaignTestSends")
      .withIndex("by_user_event_and_test_id", (q) =>
        q.eq("userId", userId).eq("eventId", eventId).eq("testId", testId),
      )
      .first();

    if (!retried) {
      const recentSends = await ctx.db
        .query("campaignTestSends")
        .withIndex("by_user_and_sent_at", (q) => q.eq("userId", userId).gt("sentAt", windowStart))
        .take(TEST_SEND_LIMIT);

      if (recentSends.length >= TEST_SEND_LIMIT) {
        return { kind: "rate-limited" as const };
      }
    }

    const org = await ctx.db.get("organizations", orgId);

    if (!org) return { kind: "org-missing" as const };

    if (!retried) {
      const expiredSends = await ctx.db
        .query("campaignTestSends")
        .withIndex("by_user_and_sent_at", (q) => q.eq("userId", userId).lte("sentAt", windowStart))
        .take(TEST_SEND_PRUNE_BATCH);

      await Promise.all(expiredSends.map((entry) => ctx.db.delete("campaignTestSends", entry._id)));
      await ctx.db.insert("campaignTestSends", { userId, eventId, testId, sentAt: now });
    }

    const fields = await listActiveParticipantFields(ctx, eventId);

    return {
      kind: "ready" as const,
      eventName: event.name,
      contactEmail: event.contactEmail ?? null,
      brand: await emailBrandFor(ctx, org),
      fields: fields.map(({ key, label }) => ({ key, label })),
    };
  },
});

/**
 * Immediately start dispatching a scheduled Campaign and cancel its pending scheduled job.
 *
 * @throws {ConvexError} When the Campaign is missing or no longer scheduled, so no audit entry is recorded.
 */
export const sendScheduledNow = memberMutation({
  permission: "campaigns:manage",
  audit: { action: "Requested campaign send", table: "emailCampaigns" },
  args: { campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { campaignId }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign)
      throw new ConvexError("Email not found. Reload the page and check it still exists.");
    await requireEventWithMembership(ctx, campaign.eventId);

    const requested = await requestCampaignChange(ctx, campaign, {
      type: "send-requested",
      now: Date.now(),
    });

    if (Result.isFailure(requested)) {
      throw Match.valueTags(requested.failure, {
        TransitionRejectedError: (rejected) => new ConvexError(rejected.reason),
      });
    }
  },
});

/**
 * Cancel a scheduled Campaign and its pending scheduled dispatch job.
 *
 * @throws {ConvexError} When the Campaign is missing or no longer scheduled, so no audit entry is recorded.
 */
export const cancelScheduled = memberMutation({
  permission: "campaigns:manage",
  audit: { action: "Cancelled campaign", table: "emailCampaigns" },
  args: { campaignId: v.id("emailCampaigns") },
  handler: async (ctx, { campaignId }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign)
      throw new ConvexError("Email not found. Reload the page and check it still exists.");
    await requireEventWithMembership(ctx, campaign.eventId);

    const requested = await requestCampaignChange(ctx, campaign, {
      type: "cancellation-requested",
      now: Date.now(),
    });

    if (Result.isFailure(requested)) {
      throw Match.valueTags(requested.failure, {
        TransitionRejectedError: (rejected) => new ConvexError(rejected.reason),
      });
    }
  },
});
