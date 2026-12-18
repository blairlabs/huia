import { defineTable } from "convex/server";
import { v } from "convex/values";
import { vEmailId } from "@convex-dev/resend";
import { notificationEventType } from "@/shared/notification-events";

const notificationVerification = v.union(
  v.object({ kind: v.literal("none") }),
  v.object({
    kind: v.literal("code-sent"),
    code: v.string(),
    expiresAt: v.number(),
    sentAt: v.optional(v.number()),
    attempts: v.number(),
  }),
  v.object({
    kind: v.literal("send-failed"),
    code: v.string(),
    expiresAt: v.number(),
    sentAt: v.optional(v.number()),
    attempts: v.number(),
    error: v.string(),
  }),
  v.object({ kind: v.literal("locked-out") }),
  v.object({ kind: v.literal("verified"), verifiedAt: v.number() }),
);

/** Convex validator for outbound Notification email delivery purposes (`notification`, `test`, or `verification`). */
export const notificationEmailPurpose = v.union(
  v.literal("notification"),
  v.literal("test"),
  v.literal("verification"),
);

/** Table definitions for Organisation Notification channels (Discord, Pushover, or email) and tracked Notification email deliveries. */
export const notificationTables = {
  notifications: defineTable({
    orgId: v.id("organizations"),
    label: v.optional(v.string()),
    enabledEvents: v.array(notificationEventType),
    connection: v.union(
      v.object({
        channel: v.literal("discord"),
        webhookUrl: v.string(),
      }),
      v.object({
        channel: v.literal("pushover"),
        appToken: v.string(),
        userKey: v.string(),
      }),
      v.object({
        channel: v.literal("email"),
        address: v.string(),
      }),
    ),
    verification: notificationVerification,
    lastAttemptAt: v.optional(v.number()),
    lastSuccessAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_orgId", ["orgId"]),

  notificationEmailDeliveries: defineTable({
    notificationId: v.id("notifications"),
    fingerprint: v.string(),
    purpose: notificationEmailPurpose,
    resendEmailId: v.optional(vEmailId),
    devOutboxId: v.optional(v.id("devOutbox")),
    createdAt: v.number(),
  })
    .index("by_resend_email_id", ["resendEmailId"])
    .index("by_dev_outbox_id", ["devOutboxId"]),
};
