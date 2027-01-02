import { defineTable } from "convex/server";
import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod4";
import { richTextContent } from "@/shared/rich-text";
import { discountCodeTypeSchema } from "@/shared/discount-codes";
import {
  participantAnswersSchema,
  participantAnswerValueSchema,
} from "@/shared/participant-answers";
import { participantFieldTypeSchema } from "@/shared/participant-fields";

const eventImageCandidate = v.object({ storageId: v.id("_storage"), width: v.number() });

/** Convex validator for Event lifecycle statuses (`draft`, `waitlist`, `open`, or `closed`). */
export const eventStatus = v.union(
  v.literal("draft"),
  v.literal("waitlist"),
  v.literal("open"),
  v.literal("closed"),
);

/** Convex validator for why a Waitlist opening email was not sent. */
export const waitlistNotificationFailureValidator = v.object({
  reason: v.union(
    v.literal("email-not-configured"),
    v.literal("email-not-queued"),
    v.literal("email-suppressed-bounce"),
    v.literal("email-suppressed-complaint"),
  ),
});

/** Convex validator for why a Waitlist notification batch was triggered (`registration-opened` or `spot-opened`). */
export const waitlistEmailReasonValidator = v.union(
  v.literal("registration-opened"),
  v.literal("spot-opened"),
);

const fieldType = zodToConvex(participantFieldTypeSchema);

const participantAnswerValue = zodToConvex(participantAnswerValueSchema);

/** Convex validator for submitted Participant Field answer maps derived from `participantAnswersSchema`. */
export const participantAnswers = zodToConvex(participantAnswersSchema);

/** Convex validator for stored Registration and Checkout Participant Field snapshots, keyed by field ID with label, type, and answer value. */
export const fieldValues = v.record(
  v.string(),
  v.object({
    labelSnapshot: v.string(),
    typeSnapshot: fieldType,
    value: participantAnswerValue,
  }),
);

/** Convex validator for an Event Check-in session, tracking its ID, display name, and optional pending deletion timestamp. */
export const checkInSessionValidator = v.object({
  id: v.string(),
  name: v.string(),
  /** The session's Check-in count from before counts moved to `eventCheckInCounts`; never written now. Read counts with `readCheckInCounts`, which adds this; drop once live documents are cleared. */
  checkedInCount: v.optional(v.number()),
  deletingAt: v.optional(v.number()),
});

/** Convex validator for a single Check-in timestamp and the Membership that recorded it on a Ticket. */
export const ticketCheckInRecord = v.object({
  at: v.number(),
  by: v.id("memberships"),
});

/** Table definitions for Events, Participant Fields, Waitlist Entries, Registrations, Registration and Check-in counts, daily registration counts, Discount Codes, Tickets, and confirmation resends. */
export const eventTables = {
  events: defineTable({
    orgId: v.id("organizations"),
    slug: v.string(),
    name: v.string(),
    status: eventStatus,
    isPublic: v.boolean(),
    publishedAt: v.optional(v.number()),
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
    bannerVariants: v.optional(
      v.object({
        primaryWidth: v.number(),
        small: v.optional(eventImageCandidate),
        medium: v.optional(eventImageCandidate),
      }),
    ),
    imageUploadId: v.optional(v.id("eventImageUploads")),
    previewToken: v.optional(v.string()),
    checkInSessions: v.array(checkInSessionValidator),
    activeCheckInSessionId: v.string(),
    /** Counts from before Registration counts moved to `eventRegistrationCounts`; never written now. Read counts with `readRegistrationCounts`, which adds these. */
    releasedRegistrationCount: v.optional(v.number()),
    registeredCount: v.optional(v.number()),
    /** The Event's unique Check-in count from before counts moved to `eventCheckInCounts`; never written now. Read counts with `readCheckInCounts`, which adds this; drop once live documents are cleared. */
    checkedInCount: v.optional(v.number()),
    heldCount: v.optional(v.number()),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_org lists events by creation time; by_org_and_status_and_updated_at lists one status by last edit.
    .index("by_org", ["orgId"])
    .index("by_slug", ["slug"])
    .index("by_org_and_status_and_updated_at", ["orgId", "status", "updatedAt"])
    .index("by_org_is_public_last_day_sort", ["orgId", "isPublic", "lastDaySort"])
    .index("by_banner_storage", ["bannerStorageId"])
    .index("by_small_banner_storage", ["bannerVariants.small.storageId"])
    .index("by_medium_banner_storage", ["bannerVariants.medium.storageId"])
    .index("by_preview_token", ["previewToken"]),

  participantFields: defineTable({
    eventId: v.id("events"),
    key: v.string(),
    label: v.string(),
    type: fieldType,
    filledBy: v.optional(v.union(v.literal("participant"), v.literal("admin"))),
    required: v.boolean(),
    options: v.optional(
      v.array(v.object({ id: v.string(), label: v.string(), removedAt: v.optional(v.number()) })),
    ),
    order: v.number(),
    answerCount: v.number(),
    optionAnswerCounts: v.record(v.string(), v.number()),
    optionsRevision: v.number(),
    archivedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_event", ["eventId"]),

  waitlistEntries: defineTable({
    eventId: v.id("events"),
    name: v.string(),
    email: v.string(),
    nameSortKey: v.string(),
    searchText: v.string(),
    /** Set only while an opening email is being sent. */
    notificationQueuedAt: v.optional(v.number()),
    /** When the person was last sent an opening email. */
    notifiedAt: v.optional(v.number()),
    notificationFailure: v.optional(waitlistNotificationFailureValidator),
    /** Legacy failure text, no longer written; drop once live documents are cleared. */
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

  /** The last time each Event opened to its Waitlist, kept off the Event so Registrations don't conflict with it. */
  waitlistOpenings: defineTable({
    eventId: v.id("events"),
    openedAt: v.number(),
    reason: waitlistEmailReasonValidator,
    /** When the Event's latest follow-up runs, to tell people who had been told less than an hour before the opening. */
    followUpAt: v.optional(v.number()),
    /** Scheduled follow-up job for `followUpAt`, cancelled when a newer opening replaces it. */
    followUpJobId: v.optional(v.id("_scheduled_functions")),
  }).index("by_event", ["eventId"]),

  registrations: defineTable({
    eventId: v.id("events"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    nameSortKey: v.string(),
    searchText: v.string(),
    fieldValues,
    capacityReleasedAt: v.optional(v.number()),
    createdDay: v.number(),
    /** The `registrationDays` shard this Registration counts in; absent when it was counted before the rollup was sharded. */
    createdDayShard: v.optional(v.number()),
    updatedAt: v.number(),
  })
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event lists registrations by creation time; by_event_and_email filters by email.
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "attendeeEmail"])
    .index("by_event_and_name_sort_key", ["eventId", "nameSortKey"])
    .searchIndex("search_text", { searchField: "searchText", filterFields: ["eventId"] }),

  /** An Event's Check-in counts split across `CHECK_IN_COUNT_SHARDS` rows, so concurrent Check-ins write different rows; `readCheckInCounts` sums them. Counts are signed changes, so one shard can be negative. */
  eventCheckInCounts: defineTable({
    eventId: v.id("events"),
    shard: v.number(),
    checkedInCount: v.number(),
    sessionCheckedInCounts: v.record(v.string(), v.number()),
  }).index("by_event_and_shard", ["eventId", "shard"]),

  /**
   * An Event's occupied, held and released seat counts and its Waitlist Entry count as signed changes, kept off the Event so Registrations don't conflict with Check-ins, edits and the Event's readers.
   * A capacity-limited Event writes only shard 0, which its Capacity check reads with the rest in the same transaction, so seats are never oversold. An unlimited Event has no Capacity check, so it spreads its writes over `REGISTRATION_COUNT_SHARDS` rows and concurrent Registrations rarely conflict.
   */
  eventRegistrationCounts: defineTable({
    eventId: v.id("events"),
    shard: v.number(),
    registeredCount: v.number(),
    heldCount: v.number(),
    releasedRegistrationCount: v.number(),
    waitlistCount: v.number(),
  }).index("by_event_and_shard", ["eventId", "shard"]),

  registrationDays: defineTable({
    orgId: v.id("organizations"),
    day: v.number(),
    /** Set on every row written since the rollup was sharded (see `pickRegistrationDayShard`); readers sum a day's rows whatever their shard. */
    shard: v.optional(v.number()),
    count: v.number(),
  }).index("by_org_and_day_and_shard", ["orgId", "day", "shard"]),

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
    checkIns: v.record(v.string(), ticketCheckInRecord),
    hasCheckIn: v.boolean(),
    updatedAt: v.number(),
  })
    .index("by_registration", ["registrationId"])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes -- by_event lists tickets in registration order for multi-session filtering and cascade delete; by_event_and_has_check_in filters checked-in vs not-checked-in.
    .index("by_event", ["eventId"])
    .index("by_event_and_has_check_in", ["eventId", "hasCheckIn"])
    .index("by_access_token", ["accessToken"]),

  confirmationResends: defineTable({
    eventId: v.id("events"),
    email: v.string(),
    lastRequestedAt: v.number(),
    recentRequestTimes: v.array(v.number()),
    totalCount: v.number(),
    lastRequestId: v.optional(v.string()),
  }).index("by_event_and_email", ["eventId", "email"]),
};
