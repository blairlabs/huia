import { defineTable } from "convex/server";
import { v } from "convex/values";
import { vEmailId } from "@convex-dev/resend";
import { notificationEventType } from "@/shared/notification-events";

/** Convex validator for why a Notification delivery or verification email failed; `status` is the provider's HTTP status and `detail` its own redacted text. */
export const notificationFailureValidator = v.union(
  v.object({ reason: v.literal("unreachable") }),
  v.object({
    reason: v.union(v.literal("rate-limited"), v.literal("provider-error"), v.literal("rejected")),
    status: v.number(),
    detail: v.optional(v.string()),
  }),
  v.object({
    reason: v.union(
      v.literal("email-not-configured"),
      v.literal("email-rejected"),
      v.literal("email-complained"),
      v.literal("email-suppressed-bounce"),
      v.literal("email-suppressed-complaint"),
    ),
  }),
  v.object({
    reason: v.union(v.literal("email-bounced"), v.literal("email-failed")),
    detail: v.optional(v.string()),
  }),
);

/** Convex validator for the outcome of one Notification delivery attempt. */
export const notificationDeliveryOutcomeValidator = v.union(
  v.object({ kind: v.literal("delivered") }),
  v.object({ kind: v.literal("failed"), failure: notificationFailureValidator }),
);

/** Convex validator for a clicked Notification test send: still `sending`, or its delivery outcome. */
export const notificationTestSendOutcomeValidator = v.union(
  v.object({ kind: v.literal("sending") }),
  ...notificationDeliveryOutcomeValidator.members,
);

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
    failure: v.optional(notificationFailureValidator),
    /** Legacy failure text, no longer written; drop once live documents are cleared. */
    error: v.optional(v.string()),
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
    lastFailure: v.optional(notificationFailureValidator),
    /** Legacy failure text, no longer written; drop once live documents are cleared. */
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

  /** One row per clicked test send to one connection, so a retry with the same `testId` replays its outcome instead of messaging the destination again, and each user's recent rows count towards their rate limit; a failure is stored without provider `detail`. */
  notificationTestSends: defineTable({
    userId: v.id("users"),
    notificationId: v.id("notifications"),
    testId: v.string(),
    /** SHA-256 hex digest of the connection fingerprint the test was sent to, so the row holds no webhook URL or credentials; a retry after the connection changed is a new test. */
    connectionDigest: v.string(),
    outcome: notificationTestSendOutcomeValidator,
    createdAt: v.number(),
  })
    .index("by_notification_test_id_and_connection", [
      "notificationId",
      "testId",
      "connectionDigest",
    ])
    .index("by_user_and_created_at", ["userId", "createdAt"])
    .index("by_created_at", ["createdAt"]),
};
