import { defineTable } from "convex/server";
import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod4";
import { fieldValues } from "@/convex/tables/events";
import { disputeStatusSchema } from "@/shared/payment-disputes";

/** Convex validator for Payment dispute lifecycle statuses derived from `disputeStatusSchema`. */
export const paymentDisputeStatus = zodToConvex(disputeStatusSchema);

const checkoutDiscount = v.object({
  codeId: v.id("discountCodes"),
  code: v.string(),
  amountCents: v.number(),
});

const checkoutDetail = v.union(
  v.object({
    kind: v.literal("pending"),
    seatHeld: v.boolean(),
    discountReserved: v.boolean(),
    attachingUntil: v.optional(v.number()),
    asyncHoldApplied: v.optional(v.literal(true)),
  }),
  v.object({
    kind: v.literal("completed"),
    registrationId: v.id("registrations"),
    completedAt: v.number(),
    ticketHandoffOpen: v.boolean(),
  }),
  v.object({ kind: v.literal("expired") }),
  v.object({
    kind: v.literal("refunded"),
    refund: v.union(
      v.object({ kind: v.literal("pending") }),
      v.object({ kind: v.literal("succeeded"), at: v.number() }),
      v.object({ kind: v.literal("failed"), at: v.number() }),
    ),
  }),
);

/** Table definitions for paid Checkout sessions (including Seat holds and refunds), each Event's revenue total, and Payment disputes. */
export const checkoutTables = {
  checkoutSessions: defineTable({
    eventId: v.id("events"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    searchText: v.string(),
    fieldValues,
    discount: v.optional(checkoutDiscount),
    amountCents: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("completed"),
      v.literal("expired"),
      v.literal("refunded"),
    ),
    detail: checkoutDetail,
    deletedEvent: v.optional(
      v.object({
        orgId: v.id("organizations"),
        name: v.string(),
        contactEmail: v.optional(v.string()),
      }),
    ),
    stripeSessionId: v.optional(v.string()),
    stripePaymentIntentId: v.optional(v.string()),
    disputed: v.optional(v.literal(true)),
    lostDisputeCents: v.optional(v.number()),
    refundedCents: v.optional(v.number()),
    refundRevision: v.optional(v.number()),
    submissionKey: v.string(),
    stripeExpiresAt: v.number(),
    expiresAt: v.number(),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event lists an Event's Checkouts by creation time; the longer indexes filter by email, submission key, status, or refund outcome.
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "attendeeEmail"])
    .index("by_event_and_deleted_org", ["eventId", "deletedEvent.orgId"])
    .index("by_submission_key", ["submissionKey"])
    .index("by_event_and_submission_key_and_status", ["eventId", "submissionKey", "status"])
    .index("by_stripe_session", ["stripeSessionId"])
    .index("by_stripe_payment_intent", ["stripePaymentIntentId"])
    .index("by_status_and_expiry", ["status", "expiresAt"])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event_and_status lists Payments in creation order; by_event_and_status_and_expiry finds lapsed holds by expiry; by_event_and_status_and_refund lists one refund outcome.
    .index("by_event_and_status", ["eventId", "status"])
    .index("by_event_and_status_and_expiry", ["eventId", "status", "expiresAt"])
    .index("by_event_and_status_and_refund", ["eventId", "status", "detail.refund.kind"])
    .index("by_event_and_disputed", ["eventId", "disputed"])
    .index("by_completed_registration", ["detail.registrationId"])
    .searchIndex("search_text", { searchField: "searchText", filterFields: ["eventId"] }),

  /**
   * `paidCents` is the sum of `keptCents` over all of an Event's completed Checkouts, or `null`
   * when they were too many to sum in one transaction. Creating an Event creates its row; an Event
   * older than this table gets one at its next Checkout completion. A separate table keeps these
   * writes off the `events` document every Event page subscribes to.
   */
  eventRevenue: defineTable({
    eventId: v.id("events"),
    paidCents: v.union(v.number(), v.null()),
  }).index("by_event", ["eventId"]),

  paymentDisputes: defineTable({
    stripeDisputeId: v.string(),
    stripePaymentIntentId: v.optional(v.string()),
    checkoutId: v.optional(v.id("checkoutSessions")),
    status: paymentDisputeStatus,
    amountCents: v.number(),
    checkedInAt: v.optional(v.number()),
    revision: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_stripe_dispute_id", ["stripeDisputeId"])
    .index("by_checkout_and_status_and_updated_at", ["checkoutId", "status", "updatedAt"]),
};
