import { defineSchema, defineTable } from "convex/server";
import { v, type Infer, type Validator } from "convex/values";
import { vEmailId } from "@convex-dev/resend";
import { convexToZod, zodToConvex } from "convex-helpers/server/zod4";
import { z } from "zod";
import { badgeAccentColorSourceSchema, badgeLineSchema } from "@/shared/badge-config";
import { badgeDimensionsSchema, paperSizeSchema } from "@/shared/badge-geometry";
import { organizationLinkPlatformSchema } from "@/shared/organisations";
import { discountCodeTypeSchema } from "@/shared/discount-codes";
import { disputeStatusSchema } from "@/shared/payment-disputes";
import { notificationEventType } from "@/shared/notification-events";
import {
  participantAnswersSchema,
  participantAnswerValueSchema,
} from "@/shared/participant-answers";
import { participantFieldTypeSchema } from "@/shared/participant-fields";
import { membershipRoleValidator } from "@/shared/permissions";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

type RichTextAttrs = Record<string, JsonValue>;

type RichTextMark = { type: string; attrs?: RichTextAttrs };

export type RichTextNode = {
  type: string;
  attrs?: RichTextAttrs;
  content?: RichTextNode[];
  marks?: RichTextMark[];
  text?: string;
};

type RequiredValidator<T> = Validator<T, "required", string>;

const jsonPrimitive = v.union(v.string(), v.number(), v.boolean(), v.null());

function jsonValue(depth: number): RequiredValidator<JsonValue> {
  if (depth <= 0) {
    // SAFETY: A leaf JSON value is exactly what jsonPrimitive validates; the cast only restores the required-validator type Convex erases on union.
    return jsonPrimitive as RequiredValidator<JsonValue>;
  }

  const child = jsonValue(depth - 1);

  // SAFETY: The union of the three JSON shapes is exactly JsonValue; the cast restores the required-validator type Convex erases on union.
  return v.union(
    jsonPrimitive,
    v.array(child),
    v.record(v.string(), child),
  ) as RequiredValidator<JsonValue>;
}

// SAFETY: The record validator accepts exactly the JsonValue map declared by RichTextAttrs.
const richTextAttrs = v.record(v.string(), jsonValue(3)) as RequiredValidator<RichTextAttrs>;

// SAFETY: The object validator matches RichTextMark field for field.
const richTextMark = v.object({
  type: v.string(),
  attrs: v.optional(richTextAttrs),
}) as RequiredValidator<RichTextMark>;

function richTextNode(depth: number): RequiredValidator<RichTextNode> {
  // SAFETY: The object validator matches RichTextNode field for field; recursion is bounded by the depth guard.
  return v.object({
    type: v.string(),
    attrs: v.optional(richTextAttrs),
    content: v.optional(v.array(depth > 0 ? richTextNode(depth - 1) : richTextLeaf)),
    marks: v.optional(v.array(richTextMark)),
    text: v.optional(v.string()),
  }) as RequiredValidator<RichTextNode>;
}

// SAFETY: The leaf object validator matches a RichTextNode without content.
const richTextLeaf = v.object({
  type: v.string(),
  attrs: v.optional(richTextAttrs),
  marks: v.optional(v.array(richTextMark)),
  text: v.optional(v.string()),
}) as RequiredValidator<RichTextNode>;

export const richTextContent = v.object({
  type: v.literal("doc"),
  content: v.optional(v.array(richTextNode(12))),
});

export type RichTextContent = Infer<typeof richTextContent>;

export const richTextContentSchema = convexToZod(richTextContent).pipe(z.custom<RichTextContent>());

export const membershipStatus = v.union(v.literal("active"), v.literal("inactive"));

export const membershipRole = membershipRoleValidator;

export const eventStatus = v.union(
  v.literal("draft"),
  v.literal("waitlist"),
  v.literal("accepting"),
  v.literal("closed"),
);

const fieldType = zodToConvex(participantFieldTypeSchema);

const participantAnswerValue = zodToConvex(participantAnswerValueSchema);

export const participantAnswers = zodToConvex(participantAnswersSchema);

const fieldValues = v.record(
  v.string(),
  v.object({
    labelSnapshot: v.string(),
    typeSnapshot: fieldType,
    value: participantAnswerValue,
  }),
);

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

export const emailSuppressionReason = v.union(v.literal("hard_bounce"), v.literal("complaint"));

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

export const brandingField = v.union(v.literal("icon"), v.literal("logo"));

export const notificationEmailPurpose = v.union(
  v.literal("notification"),
  v.literal("test"),
  v.literal("verification"),
);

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

export default defineSchema({
  users: defineTable({
    subject: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    nameCustomized: v.boolean(),
    profilePictureUrl: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    avatarCustomized: v.boolean(),
    updatedAt: v.number(),
  })
    .index("by_subject", ["subject"])
    .index("by_avatar_storage", ["avatarStorageId"]),

  organizations: defineTable({
    name: v.string(),
    timeZone: v.string(),
    iconStorageId: v.optional(v.id("_storage")),
    logoStorageId: v.optional(v.id("_storage")),
    accentColor: v.optional(v.string()),
    publicDescription: v.optional(richTextContent),
    termsUrl: v.optional(v.string()),
    privacyUrl: v.optional(v.string()),
    refundPolicyUrl: v.optional(v.string()),
    links: v.array(
      v.object({
        id: v.string(),
        platform: zodToConvex(organizationLinkPlatformSchema),
        url: v.string(),
      }),
    ),
    updatedAt: v.number(),
  }),

  memberships: defineTable({
    orgId: v.id("organizations"),
    userId: v.id("users"),
    role: membershipRole,
    status: membershipStatus,
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_org_and_user", ["orgId", "userId"])
    .index("by_org_and_status_and_role", ["orgId", "status", "role"]),

  events: defineTable({
    orgId: v.id("organizations"),
    slug: v.string(),
    name: v.string(),
    status: eventStatus,
    isPublic: v.boolean(),
    description: v.optional(richTextContent),
    location: v.optional(v.string()),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    startTime: v.optional(v.number()),
    endTime: v.optional(v.number()),
    deletingAt: v.optional(v.number()),
    lastDaySort: v.number(),
    contactEmail: v.optional(v.string()),
    ticketPriceCents: v.number(),
    capacity: v.number(),
    allowMultipleRegistrationsPerEmail: v.boolean(),
    allowlistOnly: v.boolean(),
    waitlistConfirmationText: v.optional(v.string()),
    bannerStorageId: v.optional(v.id("_storage")),
    imageUploadId: v.optional(v.id("eventImageUploads")),
    previewToken: v.optional(v.string()),
    releasedRegistrationCount: v.optional(v.number()),
    registeredCount: v.number(),
    checkedInCount: v.number(),
    waitlistCount: v.number(),
    heldCount: v.number(),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_org lists events by creation time; by_org_and_status_and_updated_at lists one status by last edit.
    .index("by_org", ["orgId"])
    .index("by_slug", ["slug"])
    .index("by_org_and_status_and_updated_at", ["orgId", "status", "updatedAt"])
    .index("by_org_is_public_last_day_sort", ["orgId", "isPublic", "lastDaySort"])
    .index("by_banner_storage", ["bannerStorageId"])
    .index("by_preview_token", ["previewToken"]),

  participantFields: defineTable({
    eventId: v.id("events"),
    key: v.string(),
    label: v.string(),
    type: fieldType,
    filledBy: v.optional(v.union(v.literal("participant"), v.literal("admin"))),
    required: v.boolean(),
    options: v.optional(v.array(v.string())),
    order: v.number(),
    answerCount: v.number(),
    archivedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_event", ["eventId"]),

  waitlistEntries: defineTable({
    eventId: v.id("events"),
    name: v.string(),
    email: v.string(),
    nameSortKey: v.string(),
    searchText: v.string(),
    notificationQueuedAt: v.optional(v.number()),
    notifiedAt: v.optional(v.number()),
    notificationError: v.optional(v.string()),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event lists entries by creation time; by_event_and_email filters by email.
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "email"])
    .index("by_event_and_name_sort_key", ["eventId", "nameSortKey"])
    .index("by_event_and_pending_notification", ["eventId", "notificationQueuedAt", "notifiedAt"])
    .index("by_event_and_notified_at", ["eventId", "notifiedAt"])
    .searchIndex("search_text", { searchField: "searchText", filterFields: ["eventId"] }),

  registrations: defineTable({
    eventId: v.id("events"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    nameSortKey: v.string(),
    searchText: v.string(),
    fieldValues,
    capacityReleasedAt: v.optional(v.number()),
    createdDay: v.number(),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event lists registrations by creation time; by_event_and_email filters by email.
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "attendeeEmail"])
    .index("by_event_and_name_sort_key", ["eventId", "nameSortKey"])
    .searchIndex("search_text", { searchField: "searchText", filterFields: ["eventId"] }),

  registrationDays: defineTable({
    orgId: v.id("organizations"),
    day: v.number(),
    count: v.number(),
  }).index("by_org_and_day", ["orgId", "day"]),

  discountCodes: defineTable({
    eventId: v.id("events"),
    code: v.string(),
    type: zodToConvex(discountCodeTypeSchema),
    value: v.number(),
    maxUses: v.optional(v.number()),
    validFrom: v.optional(v.number()),
    validUntil: v.optional(v.number()),
    usedCount: v.number(),
    active: v.boolean(),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event lists codes by creation time; by_event_and_code filters by code.
    .index("by_event", ["eventId"])
    .index("by_event_and_code", ["eventId", "code"]),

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
    submissionKey: v.string(),
    stripeExpiresAt: v.number(),
    expiresAt: v.number(),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event lists an Event's Checkouts by creation time; the longer indexes filter by email, status, or refund outcome.
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "attendeeEmail"])
    .index("by_event_and_deleted_org", ["eventId", "deletedEvent.orgId"])
    .index("by_submission_key", ["submissionKey"])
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

  paymentDisputes: defineTable({
    stripeDisputeId: v.string(),
    stripePaymentIntentId: v.optional(v.string()),
    checkoutId: v.optional(v.id("checkoutSessions")),
    status: paymentDisputeStatus,
    amountCents: v.number(),
    updatedAt: v.number(),
  })
    .index("by_stripe_dispute_id", ["stripeDisputeId"])
    .index("by_checkout_and_status_and_updated_at", ["checkoutId", "status", "updatedAt"]),

  printableTemplates: defineTable({
    eventId: v.id("events"),
    paperSize: zodToConvex(paperSizeSchema),
    badge: zodToConvex(badgeDimensionsSchema),
    orgLogoHeightMm: v.number(),
    sponsorLogoHeightMm: v.number(),
    showLogo: v.boolean(),
    showSponsorLogos: v.boolean(),
    accentEnabled: v.boolean(),
    accentColorSource: zodToConvex(badgeAccentColorSourceSchema),
    accentColorOverride: v.optional(v.string()),
    lineGapMm: v.number(),
    lines: v.array(zodToConvex(badgeLineSchema)),
    sponsorLogos: v.array(
      v.object({
        storageId: v.id("_storage"),
        order: v.number(),
      }),
    ),
    updatedAt: v.number(),
  }).index("by_event", ["eventId"]),

  printableSponsorLogoUploads: defineTable({
    orgId: v.id("organizations"),
    eventId: v.id("events"),
    templateId: v.id("printableTemplates"),
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    claimedStorageId: v.optional(v.id("_storage")),
    updatedAt: v.number(),
  })
    .index("by_template_and_claimed_storage", ["templateId", "claimedStorageId"])
    .index("by_event", ["eventId"])
    .index("by_claimed_storage", ["claimedStorageId"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  orgBrandingUploads: defineTable({
    orgId: v.id("organizations"),
    field: brandingField,
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_org_and_field", ["orgId", "field"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  orphanedStorageSweeps: defineTable({
    sweptThrough: v.number(),
    pass: v.optional(v.object({ cutoff: v.number(), cursor: v.string() })),
  }),

  userAvatarUploads: defineTable({
    userId: v.id("users"),
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  eventImageUploads: defineTable({
    orgId: v.id("organizations"),
    eventId: v.id("events"),
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_event", ["eventId"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  tickets: defineTable({
    registrationId: v.id("registrations"),
    eventId: v.id("events"),
    restriction: v.optional(
      v.union(
        v.object({ kind: v.literal("suspended"), disputeId: v.id("paymentDisputes") }),
        v.object({ kind: v.literal("void"), disputeId: v.id("paymentDisputes") }),
      ),
    ),
    accessToken: v.string(),
    totpSecret: v.string(),
    checkIn: v.union(
      v.object({ kind: v.literal("not-checked-in") }),
      v.object({
        kind: v.literal("checked-in"),
        at: v.number(),
        by: v.id("memberships"),
      }),
    ),
    updatedAt: v.number(),
  })
    .index("by_registration", ["registrationId"])
    .index("by_event_and_check_in_kind", ["eventId", "checkIn.kind"])
    .index("by_access_token", ["accessToken"]),

  confirmationResends: defineTable({
    eventId: v.id("events"),
    email: v.string(),
    lastRequestedAt: v.number(),
    recentRequestTimes: v.array(v.number()),
    totalCount: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event finds every record for event deletion; by_event_and_email enforces the per-email limit.
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "email"]),

  emailCampaigns: defineTable({
    eventId: v.id("events"),
    subject: v.string(),
    body: v.string(),
    fields: v.array(templateFieldSnapshot),
    status: campaignStatus,
    scheduledFor: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    createdByUserId: v.id("users"),
    dispatchFunctionId: v.optional(v.id("_scheduled_functions")),
    recipientCount: v.number(),
    batchesStarted: v.number(),
    dispatchStartedAt: v.optional(v.number()),
    failureNotifiedAt: v.optional(v.number()),
    activeBatch: v.optional(
      v.object({
        number: v.number(),
        deliveryIds: v.array(v.id("emailDeliveries")),
        nextCursor: v.union(v.string(), v.null()),
      }),
    ),
    updatedAt: v.number(),
  })
    .index("by_event", ["eventId"])
    .index("by_status_and_updated_at", ["status", "updatedAt"]),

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

  emailSuppressions: defineTable({
    address: v.string(),
    reason: emailSuppressionReason,
    resendEmailId: v.optional(vEmailId),
    devOutboxId: v.optional(v.id("devOutbox")),
  }).index("by_address", ["address"]),

  allowlists: defineTable({
    orgId: v.id("organizations"),
    url: v.optional(v.string()),
    secret: v.optional(v.string()),
    revision: v.number(),
    refusalMessage: v.optional(v.string()),
    refusalLinkUrl: v.optional(v.string()),
    lastError: v.optional(v.string()),
    lastErrorAt: v.optional(v.number()),
    failureNotifiedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_org", ["orgId"]),

  verificationCodes: defineTable({
    eventId: v.id("events"),
    email: v.string(),
    requestHash: v.string(),
    codeHash: v.string(),
    failedAttempts: v.number(),
    expiresAt: v.number(),
  })
    .index("by_request_hash", ["requestHash"])
    .index("by_expires_at", ["expiresAt"]),

  altchaSecrets: defineTable({
    hmacSecret: v.string(),
  }),

  usedAltchaChallenges: defineTable({
    nonce: v.string(),
    expiresAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_expires_at", ["expiresAt"]),

  devOutbox: defineTable({
    from: v.string(),
    to: v.string(),
    replyTo: v.optional(v.string()),
    subject: v.string(),
    html: v.string(),
    idempotencyKey: v.string(),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("bounced"),
      v.literal("complained"),
    ),
  }).index("by_idempotency_key", ["idempotencyKey"]),

  devSeedState: defineTable({
    key: v.string(),
    seededAt: v.number(),
  }).index("by_key", ["key"]),
});
