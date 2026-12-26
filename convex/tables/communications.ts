import { defineTable } from "convex/server";
import { v } from "convex/values";
import { vEmailId } from "@convex-dev/resend";
import { richTextContent } from "@/shared/rich-text";

const templateFieldSnapshot = v.object({
  _id: v.id("participantFields"),
  key: v.string(),
  label: v.string(),
});

const campaignStatus = v.union(
  v.literal("scheduled"),
  v.literal("sending"),
  v.literal("sent"),
  v.literal("canceled"),
);

/** Convex validator for per-recipient Campaign email delivery lifecycle statuses. */
export const deliveryStatus = v.union(
  v.literal("pending"),
  v.literal("queued"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("bounced"),
  v.literal("complained"),
  v.literal("failed"),
  v.literal("suppressed"),
);

/** Convex validator for why a Suppressed address is blocked from receiving emails. */
export const emailSuppressionReason = v.union(v.literal("hard_bounce"), v.literal("complaint"));

/** Table definitions for Campaigns, rich-text Campaign bodies, test-send rate tracking, email deliveries, manual email idempotency, and Suppressed addresses. */
export const communicationTables = {
  emailCampaigns: defineTable({
    eventId: v.id("events"),
    subject: v.string(),
    fields: v.array(templateFieldSnapshot),
    status: campaignStatus,
    scheduledFor: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    createdByUserId: v.id("users"),
    dispatchFunctionId: v.optional(v.id("_scheduled_functions")),
    recipientCount: v.number(),
    dispatchedCount: v.optional(v.number()),
    batchesStarted: v.number(),
    dispatchStartedAt: v.optional(v.number()),
    failureNotifiedAt: v.optional(v.number()),
    activeBatch: v.optional(
      v.object({
        number: v.number(),
        deliveryIds: v.array(v.id("emailDeliveries")),
        nextCursor: v.union(v.string(), v.null()),
        /** Set once recovery has sent a stalled batch again, so a second stall finishes it instead. */
        resumed: v.optional(v.boolean()),
      }),
    ),
    updatedAt: v.number(),
  })
    .index("by_event", ["eventId"])
    .index("by_status_and_updated_at", ["status", "updatedAt"]),

  emailCampaignBodies: defineTable({
    campaignId: v.id("emailCampaigns"),
    eventId: v.id("events"),
    body: richTextContent,
  })
    .index("by_campaign", ["campaignId"])
    .index("by_event", ["eventId"]),

  campaignTestSends: defineTable({
    userId: v.id("users"),
    /** Client-minted id of the click that spent this slot; optional because rows written before it had none, and they expire within the rate-limit window. */
    testId: v.optional(v.string()),
    /** Event the test was sent for; optional for the same reason as `testId`. */
    eventId: v.optional(v.id("events")),
    sentAt: v.number(),
  })
    .index("by_user_and_sent_at", ["userId", "sentAt"])
    .index("by_user_event_and_test_id", ["userId", "eventId", "testId"]),

  emailDeliveries: defineTable({
    campaignId: v.id("emailCampaigns"),
    eventId: v.id("events"),
    registrationId: v.id("registrations"),
    toAddress: v.string(),
    status: deliveryStatus,
    resendEmailId: v.optional(vEmailId),
    devOutboxId: v.optional(v.id("devOutbox")),
    error: v.optional(v.string()),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_campaign lists deliveries by creation time; by_campaign_and_status filters by status.
    .index("by_campaign", ["campaignId"])
    .index("by_campaign_and_status", ["campaignId", "status"])
    .index("by_event", ["eventId"])
    .index("by_status_and_updated_at", ["status", "updatedAt"])
    .index("by_resend_email_id", ["resendEmailId"])
    .index("by_dev_outbox_id", ["devOutboxId"]),

  manualEmails: defineTable({
    idempotencyKey: v.string(),
    resendEmailId: vEmailId,
  }).index("by_idempotency_key", ["idempotencyKey"]),

  emailSuppressions: defineTable({
    address: v.string(),
    reason: emailSuppressionReason,
    resendEmailId: v.optional(vEmailId),
    devOutboxId: v.optional(v.id("devOutbox")),
  }).index("by_address", ["address"]),
};
