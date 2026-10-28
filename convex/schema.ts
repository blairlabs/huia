import { defineSchema, defineTable } from "convex/server";
import { v, type Infer, type Validator } from "convex/values";
import { vEmailId } from "@convex-dev/resend";
import { discordWebhookEventType } from "./lib/discordWebhookEvents";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

type RichTextAttrs = Record<string, JsonValue>;

type RichTextMark = { type: string; attrs?: RichTextAttrs };

type RichTextNode = {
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

// Matches the Tiptap JSONContent produced by src/components/rich-text-editor.tsx:
// a root doc node containing nested nodes, optional text, marks, and JSON attrs.
export const richTextContent = v.object({
  type: v.literal("doc"),
  content: v.optional(v.array(richTextNode(12))),
});

export type RichTextContent = Infer<typeof richTextContent>;

// One organisation, one role. Everyone with an active Membership is an admin.
export const membershipRole = v.literal("admin");
export const membershipStatus = v.union(v.literal("active"), v.literal("inactive"));

export const eventStatus = v.union(
  v.literal("draft"),
  v.literal("waitlist"),
  v.literal("accepting"),
  v.literal("closed"),
);

export const fieldType = v.union(
  v.literal("text"),
  v.literal("textarea"),
  v.literal("select"),
  v.literal("checkbox"),
);

const fieldValues = v.record(
  v.string(),
  v.object({
    labelSnapshot: v.string(),
    typeSnapshot: fieldType,
    value: v.union(v.string(), v.boolean(), v.null()),
  }),
);

const templateFieldSnapshot = v.object({
  _id: v.id("participantFields"),
  key: v.string(),
  label: v.string(),
});

// Communications channel. Email-only for now; a future "sms" literal slots in
// here without reshaping the campaign or delivery tables.
export const communicationChannel = v.union(v.literal("email"));

const campaignStatus = v.union(
  v.literal("draft"),
  v.literal("scheduled"),
  v.literal("sending"),
  v.literal("sent"),
  v.literal("canceled"),
);

// Delivery lifecycle: "pending" until handed to the Resend component, then
// "queued". Resend webhook events move it to "sent" and on to "delivered",
// "bounced", "complained", or "failed".
export const deliveryStatus = v.union(
  v.literal("pending"),
  v.literal("queued"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("bounced"),
  v.literal("complained"),
  v.literal("failed"),
);

const badgeLinePosition = v.union(v.literal("top"), v.literal("middle"), v.literal("bottom"));

const badgeHorizontalAlignment = v.union(
  v.literal("left"),
  v.literal("center"),
  v.literal("right"),
);

const badgeLineFontWeight = v.union(v.literal(400), v.literal(500), v.literal(600), v.literal(700));
const badgeAccentColorSource = v.union(v.literal("organization"), v.literal("custom"));
const sheetOrientation = v.union(v.literal("portrait"), v.literal("landscape"));

const badgeDimensions = v.object({
  widthMm: v.number(),
  heightMm: v.number(),
  cornerRadiusMm: v.number(),
  contentPaddingMm: v.number(),
});

const cutGuidesConfig = v.object({
  enabled: v.boolean(),
  color: v.string(),
  strokeWidthMm: v.number(),
});

export default defineSchema({
  users: defineTable({
    // Authentik's `sub` claim. There is one issuer, so the subject alone is
    // stable and unique across email and name changes.
    subject: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    // Set once the person saves a name in Lectern, so a later login stops
    // refreshing it from the identity provider.
    nameCustomized: v.boolean(),
    // The effective avatar URL: either the identity provider's `picture` or a
    // stored upload. `avatarCustomized` freezes it against later logins.
    profilePictureUrl: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    avatarCustomized: v.boolean(),
    updatedAt: v.number(),
  })
    .index("by_subject", ["subject"])
    .index("by_avatar_storage", ["avatarStorageId"]),

  // The one organisation this deployment runs. A seeded row; nothing reads a slug.
  organizations: defineTable({
    name: v.string(),
    // IANA identifier such as "Pacific/Auckland". The public Events list
    // starts "today" in this zone, and timestamps are shown in it.
    timeZone: v.string(),
    iconStorageId: v.optional(v.id("_storage")),
    logoStorageId: v.optional(v.id("_storage")),
    accentColor: v.optional(v.string()),
    publicDescription: v.optional(richTextContent),
    // Optional policy links rendered on public pages. Must be https URLs.
    termsUrl: v.optional(v.string()),
    privacyUrl: v.optional(v.string()),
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
    // "Is there any active admin?" and "is this the last one?" read this.
    .index("by_org_and_status", ["orgId", "status"]),

  events: defineTable({
    orgId: v.id("organizations"),
    slug: v.string(),
    name: v.string(),
    status: eventStatus,
    // Denormalised copy of isPublicEventStatus(status) so the public page can
    // page one index stream across the three public statuses.
    isPublic: v.boolean(),
    description: v.optional(richTextContent),
    location: v.optional(v.string()),
    // Coordinates for the public map, always present together with each other,
    // beside the free-text location label.
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    // The Event's last day (its end date, else its start date), used to find
    // events that have not ended without scanning the table.
    lastDaySort: v.number(),
    contactEmail: v.optional(v.string()),
    ticketPriceCents: v.number(),
    // The most Participants the Event will register. 0 means unlimited; otherwise
    // a whole number from 1 to MAX_EVENT_CAPACITY. Registration stops at this
    // number, and a pending paid Checkout holds a spot against it.
    capacity: v.number(),
    // When false, an email can register only once per Event. Events for children
    // often need several Registrations under one parent's email.
    allowMultipleRegistrationsPerEmail: v.boolean(),
    waitlistConfirmationText: v.optional(v.string()),
    bannerStorageId: v.optional(v.id("_storage")),
    imageUploadId: v.optional(v.id("eventImageUploads")),
    // Denormalised counters, maintained by the registration/ticket/waitlist
    // mutations, so analytics and capped-list totals never have to scan the
    // registrations, tickets, or waitlist entries tables.
    registeredCount: v.number(),
    checkedInCount: v.number(),
    waitlistCount: v.number(),
    // Seats held by pending paid Checkouts, counted against capacity alongside
    // registeredCount. Maintained by the checkout mutations in lib/capacity.ts.
    heldCount: v.number(),
    updatedAt: v.number(),
  })
    // Lists events by creation time; by_org_and_status sorts by status.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_org", ["orgId"])
    // Event slugs are unique across the whole site: the public URL is /events/$slug.
    .index("by_slug", ["slug"])
    .index("by_org_and_status", ["orgId", "status"])
    // The public page lists Events that have not ended, soonest last day first,
    // as one index range.
    .index("by_org_is_public_last_day_sort", ["orgId", "isPublic", "lastDaySort"])
    .index("by_banner_storage", ["bannerStorageId"]),

  participantFields: defineTable({
    eventId: v.id("events"),
    key: v.string(),
    label: v.string(),
    type: fieldType,
    required: v.boolean(),
    options: v.optional(v.array(v.string())),
    order: v.number(),
    // Denormalised count of registrations with a non-empty answer for this field.
    answerCount: v.number(),
    archivedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_event", ["eventId"]),

  waitlistEntries: defineTable({
    eventId: v.id("events"),
    name: v.string(),
    email: v.string(),
    notificationQueuedAt: v.optional(v.number()),
    notifiedAt: v.optional(v.number()),
    notificationError: v.optional(v.string()),
    updatedAt: v.number(),
  })
    // Lists entries by creation time; by_event_and_email sorts by email.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "email"])
    .index("by_event_and_notification_queued_at", ["eventId", "notificationQueuedAt"])
    .index("by_event_and_notified_at", ["eventId", "notifiedAt"]),

  registrations: defineTable({
    eventId: v.id("events"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    fieldValues,
    updatedAt: v.number(),
  })
    // Lists registrations by creation time; by_event_and_email sorts by email.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "attendeeEmail"])
    // Manual check-in lookup. Two indexes because a search index has one
    // search field, and a name search must reach past the capped list page.
    .searchIndex("search_attendee_name", {
      searchField: "attendeeName",
      filterFields: ["eventId"],
    })
    .searchIndex("search_attendee_email", {
      searchField: "attendeeEmail",
      filterFields: ["eventId"],
    }),

  discountCodes: defineTable({
    eventId: v.id("events"),
    code: v.string(),
    type: v.union(v.literal("percent"), v.literal("amount"), v.literal("free")),
    value: v.number(),
    maxUses: v.optional(v.number()),
    usedCount: v.number(),
    active: v.boolean(),
    updatedAt: v.number(),
  })
    // Lists codes by creation time; by_event_and_code sorts by code.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_event", ["eventId"])
    .index("by_event_and_code", ["eventId", "code"]),

  checkoutSessions: defineTable({
    eventId: v.id("events"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    fieldValues,
    discountCodeId: v.optional(v.id("discountCodes")),
    discountUseReserved: v.optional(v.boolean()),
    amountCents: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("completed"),
      v.literal("expired"),
      v.literal("refunded"),
    ),
    // True while this pending checkout holds a seat against the Event's capacity.
    // Cleared when the checkout expires, is refunded, or converts on payment.
    seatHeld: v.boolean(),
    stripeSessionId: v.optional(v.string()),
    registrationId: v.optional(v.id("registrations")),
    // Set once Stripe confirms the refund of a payment that arrived after the
    // Event filled up (a checkout that could no longer hold a seat).
    refundedAt: v.optional(v.number()),
    // Set when the refund cannot be completed: Stripe rejected it permanently,
    // there is no PaymentIntent to refund, or every retry failed. The dashboard
    // points an Admin at these to refund by hand in Stripe.
    refundFailedAt: v.optional(v.number()),
    // Client-generated key for one registration form attempt. Retries and
    // double-submits of the same attempt reuse the pending checkout; a new
    // attempt (e.g. a parent registering a second child with the same email)
    // gets its own checkout.
    submissionKey: v.string(),
    // Unix seconds passed to Stripe as `expires_at`. Stored so a retried
    // session create sends identical params under the same idempotency key.
    stripeExpiresAt: v.number(),
    expiresAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_event_and_email", ["eventId", "attendeeEmail"])
    .index("by_submission_key", ["submissionKey"])
    .index("by_stripe_session", ["stripeSessionId"])
    .index("by_status_and_expiry", ["status", "expiresAt"])
    // Reclaims one Event's lapsed seat holds before declaring it full.
    .index("by_event_and_status_and_expiry", ["eventId", "status", "expiresAt"])
    // Counts refunds that failed without scanning every successful refund.
    .index("by_event_and_refund_failed_at", ["eventId", "refundFailedAt"]),

  printableTemplates: defineTable({
    eventId: v.id("events"),
    // Extensible printable kind. Starts at "badge"; a future "placard" type can
    // be added here without reshaping existing data.
    type: v.union(v.literal("badge")),
    // Sheet the badges are tiled onto. A4 is the default (NZ market); A3 is
    // reserved for the future placards feature.
    paperSize: v.union(v.literal("a4"), v.literal("a3")),
    sheetOrientation,
    sheetMarginMm: v.number(),
    sheetBadgeGapXMm: v.number(),
    sheetBadgeGapYMm: v.number(),
    badge: badgeDimensions,
    orgLogoHeightMm: v.number(),
    orgLogoAlignment: v.optional(badgeHorizontalAlignment),
    sponsorLogoHeightMm: v.number(),
    sponsorLogoAlignment: v.optional(badgeHorizontalAlignment),
    showLogo: v.boolean(),
    showSponsorLogos: v.boolean(),
    cutGuides: cutGuidesConfig,
    accentEnabled: v.boolean(),
    accentColorSource: badgeAccentColorSource,
    accentColorOverride: v.optional(v.string()),
    accentHeightMm: v.number(),
    lineGapMm: v.number(),
    sponsorLogoGapMm: v.number(),
    orgLogoTextGapMm: v.number(),
    sponsorLogoTextGapMm: v.number(),
    lines: v.array(
      v.object({
        id: v.string(),
        template: v.string(),
        position: badgeLinePosition,
        horizontalAlignment: v.optional(badgeHorizontalAlignment),
        fontFamily: v.string(),
        fontSizePt: v.number(),
        fontWeight: badgeLineFontWeight,
        textColor: v.string(),
        order: v.number(),
      }),
    ),
    // Bounded, small collection of sponsor logos; capped server-side.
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
    .index("by_template", ["templateId"])
    .index("by_event", ["eventId"])
    .index("by_claimed_storage", ["claimedStorageId"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  orgBrandingUploads: defineTable({
    orgId: v.id("organizations"),
    field: v.union(v.literal("icon"), v.literal("logo")),
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_org_and_field", ["orgId", "field"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  // A profile photo upload in progress. Same claim/cleanup lifecycle as
  // orgBrandingUploads, scoped to the signed-in user.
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
    accessToken: v.string(),
    totpSecret: v.string(),
    checkedInAt: v.optional(v.number()),
    checkedInBy: v.optional(v.id("memberships")),
    updatedAt: v.number(),
  })
    .index("by_registration", ["registrationId"])
    .index("by_event", ["eventId"])
    .index("by_access_token", ["accessToken"]),

  // A message an organiser composes for an event. Channel-agnostic: recipient
  // resolution, templating, scheduling and the delivery lifecycle are shared;
  // only the final send step branches on `channel`.
  emailCampaigns: defineTable({
    eventId: v.id("events"),
    channel: communicationChannel,
    subject: v.string(),
    // Plain text with `{{ variable }}` placeholders (name, email, field keys).
    body: v.string(),
    // Snapshot the variable fields at compose time so per-recipient sends don't
    // refetch identical participant field metadata for every delivery.
    fields: v.array(templateFieldSnapshot),
    status: campaignStatus,
    scheduledFor: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    createdByUserId: v.id("users"),
    // The scheduled dispatch, kept so a scheduled send can be cancelled.
    dispatchFunctionId: v.optional(v.id("_scheduled_functions")),
    // Written only by the sequential dispatcher, once per batch, so the
    // campaign document never takes per-delivery writes. Per-status delivery
    // counts are derived from the emailDeliveries by_campaign_and_status index.
    recipientCount: v.number(),
    batchesStarted: v.number(),
    // Set by the campaign's first dispatch. A campaign starts at most once, so
    // a send-now racing the scheduled run cannot insert duplicate deliveries.
    dispatchStartedAt: v.optional(v.number()),
    // The batch the send action is working on. Cleared when it finishes; the
    // stalled-campaign cron closes a batch whose action died.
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

  // One row per recipient of a campaign — kept off the campaign document so the
  // recipient list never bloats a single doc (1MB limit) and per-send status
  // churn doesn't contend with campaign reads.
  emailDeliveries: defineTable({
    campaignId: v.id("emailCampaigns"),
    eventId: v.id("events"),
    registrationId: v.id("registrations"),
    toAddress: v.string(),
    status: deliveryStatus,
    // Set once the delivery is queued: the Resend component's email id, or on
    // a local backend without RESEND_API_KEY, the dev outbox row (see SentEmail
    // in lib/resend.ts).
    resendEmailId: v.optional(vEmailId),
    devOutboxId: v.optional(v.id("devOutbox")),
    error: v.optional(v.string()),
    updatedAt: v.number(),
  })
    // Lists deliveries by creation time; by_campaign_and_status sorts by status.
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index("by_campaign", ["campaignId"])
    .index("by_campaign_and_status", ["campaignId", "status"])
    .index("by_event", ["eventId"])
    .index("by_status_and_updated_at", ["status", "updatedAt"])
    .index("by_resend_email_id", ["resendEmailId"])
    .index("by_dev_outbox_id", ["devOutboxId"]),

  // One Discord webhook per Organisation: the channel Admins connect on
  // Settings → Discord webhook.
  discordWebhooks: defineTable({
    orgId: v.id("organizations"),
    url: v.string(),
    enabledEvents: v.array(discordWebhookEventType),
    lastAttemptAt: v.optional(v.number()),
    lastSuccessAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_orgId", ["orgId"]),

  // Email captured instead of sent, on a local Convex backend without
  // RESEND_API_KEY (convex/devOutbox.ts). Listed newest first by
  // _creationTime at /dev/mailbox. Never written on a cloud deployment.
  devOutbox: defineTable({
    from: v.string(),
    to: v.string(),
    replyTo: v.optional(v.string()),
    subject: v.string(),
    html: v.string(),
    idempotencyKey: v.string(),
    // Advanced by the simulated Resend events, like the component's status.
    status: v.union(v.literal("queued"), v.literal("sent"), v.literal("delivered")),
  }).index("by_idempotency_key", ["idempotencyKey"]),

  // Marks the fixed dataset as written (convex/devSeed.ts). Signing in as a
  // seeded user creates their `users` row, so the marker cannot be a seeded row.
  devSeedState: defineTable({
    key: v.string(),
    seededAt: v.number(),
  }).index("by_key", ["key"]),
});
