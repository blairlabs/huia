import { z } from "zod";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { discountCodeTypeSchema } from "@/shared/discount-codes";
import { eventScheduleIsoStrings } from "@/shared/event-schedule";
import { EVENT_STATUSES } from "@/shared/event-status";
import { CURRENCY_CODE } from "@/shared/money";
import { organizationLinkPlatformSchema } from "@/shared/organizations";
import {
  participantAnswersByFieldKey,
  participantAnswersByKeyOutputSchema,
} from "@/shared/participant-answers";
import type { ParticipantFieldKeyRef } from "@/shared/participant-answers";
import { participantFieldTypeSchema } from "@/shared/participant-fields";
import { disputeStatusSchema } from "@/shared/payment-disputes";
import { PAYMENT_STATES } from "@/shared/payments";
import { orgCountry } from "@/shared/phone";
import { richTextToPlainText } from "@/shared/rich-text-plain-text";
import { spotsRemaining } from "@/shared/seats";
import {
  waitlistNotificationError,
  waitlistNotificationFailure,
} from "@/shared/waitlist-notification-failure";
import type { WaitlistNotificationFailureSource } from "@/shared/waitlist-notification-failure";

/** Zod schema for the complete stored Event status enum, including Draft. */
export const eventStatusSchema = z.enum(EVENT_STATUSES);

/** Zod schema for Checkout payment states, with disputes represented separately. */
export const paymentStateSchema = z.enum(PAYMENT_STATES);

/** Zod schema for Campaign delivery status from scheduled through sending, sent, or canceled. */
export const campaignStatusSchema = z.enum(["scheduled", "sending", "sent", "canceled"]);

/** Zod schema for a Waitlist Entry's email notification state. */
export const waitlistNotificationStatusSchema = z.enum(["idle", "queued", "notified", "failed"]);

/** Zod output schema for a Check-in session with its check-in count and nullable timestamp in epoch milliseconds marking when deletion began. */
export const checkInSessionSchema = z.object({
  id: z.string(),
  name: z.string(),
  checkedInCount: z.number(),
  deletingAt: z.number().nullable(),
});

/** Zod output schema for the Organisation's settings, branding URLs, links, and update time in epoch milliseconds. */
export const organizationOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  timeZone: z.string(),
  country: z.string(),
  currency: z.string(),
  accentColor: z.string().nullable(),
  publicDescription: z.string().nullable(),
  termsUrl: z.string().nullable(),
  privacyUrl: z.string().nullable(),
  refundPolicyUrl: z.string().nullable(),
  allowAiAssistants: z.boolean(),
  links: z.array(
    z.object({
      id: z.string(),
      platform: organizationLinkPlatformSchema,
      url: z.string(),
    }),
  ),
  iconUrl: z.string().nullable(),
  logoUrl: z.string().nullable(),
  updatedAt: z.number(),
});

/** Zod output schema for Event summaries with schedule fields, capacity, Registration and Check-in counts, and epoch-millisecond timestamps. */
export const eventSummaryOutputSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: eventStatusSchema,
  isPublic: z.boolean(),
  publishedAt: z.number().nullable(),
  location: z.string().nullable(),
  startDate: z.iso.date().nullable(),
  endDate: z.iso.date().nullable(),
  startTime: z.iso.time({ precision: -1 }).nullable(),
  endTime: z.iso.time({ precision: -1 }).nullable(),
  ticketPriceCents: z.number(),
  currency: z.string(),
  capacity: z.number(),
  spotsRemaining: z.number().nullable(),
  registeredCount: z.number(),
  checkedInCount: z.number(),
  waitlistCount: z.number(),
  heldCount: z.number(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

/** Zod output schema extending the Event summary with public-page details, coordinates, registration options, image, and Check-in sessions. */
export const eventDetailOutputSchema = eventSummaryOutputSchema.extend({
  description: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  contactEmail: z.string().nullable(),
  allowMultipleRegistrationsPerEmail: z.boolean(),
  allowlistOnly: z.boolean(),
  waitlistConfirmationText: z.string().nullable(),
  imageUrl: z.string().nullable(),
  checkInSessions: z.array(checkInSessionSchema),
  activeCheckInSessionId: z.string(),
});

/** Zod output schema for a Ticket without its access token, with check-ins keyed by Check-in session and any restriction. */
export const safeTicketOutputSchema = z.object({
  id: z.string(),
  hasCheckIn: z.boolean(),
  checkIns: z.record(z.string(), z.object({ at: z.number(), by: z.string() })),
  restriction: z.object({ kind: z.enum(["suspended", "void"]) }).nullable(),
  updatedAt: z.number(),
});

/** Zod output schema for a Registration with its Participant details, field answers, and nullable safe Ticket. */
export const registrationOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  answers: participantAnswersByKeyOutputSchema,
  capacityReleasedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  ticket: safeTicketOutputSchema.nullable(),
});

/** Zod output schema for a Waitlist Entry with its notification state, queued/sent times, and error. */
export const waitlistEntryOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  name: z.string(),
  email: z.string(),
  notificationStatus: waitlistNotificationStatusSchema,
  notificationQueuedAt: z.number().nullable(),
  notifiedAt: z.number().nullable(),
  notificationError: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

/** Zod output schema for Checkout summaries with amounts in cents, payment and dispute states, discount, and Stripe fields. */
export const checkoutSummaryOutputSchema = z.object({
  id: z.string(),
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  amountCents: z.number(),
  currency: z.string(),
  discount: z.object({ code: z.string(), amountCents: z.number() }).nullable(),
  state: paymentStateSchema,
  disputeStatus: disputeStatusSchema.nullable(),
  completedAt: z.number().nullable(),
  stripePaymentIntentId: z.string().nullable(),
  stripeUrl: z.string().nullable(),
  createdAt: z.number(),
});

/** Zod output schema extending the Checkout summary with Event and Registration IDs, answers, expiry, and update time in epoch milliseconds. */
export const checkoutDetailOutputSchema = checkoutSummaryOutputSchema.extend({
  eventId: z.string(),
  registrationId: z.string().nullable(),
  answers: participantAnswersByKeyOutputSchema,
  expiresAt: z.number(),
  updatedAt: z.number(),
});

/** Zod output schema for a Discount Code whose value is a whole percent, cents for a fixed amount, or zero for free. */
export const discountCodeOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  code: z.string(),
  type: discountCodeTypeSchema,
  value: z.number(),
  maxUses: z.number().nullable(),
  usedCount: z.number(),
  active: z.boolean(),
  validFrom: z.number().nullable(),
  validUntil: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

/** Zod output schema for Campaign summaries with delivery status, recipient count, scheduling and sent times in epoch milliseconds. */
export const campaignSummaryOutputSchema = z.object({
  id: z.string(),
  subject: z.string(),
  status: campaignStatusSchema,
  recipientCount: z.number(),
  scheduledFor: z.number().nullable(),
  sentAt: z.number().nullable(),
  createdAt: z.number(),
});

/** Zod output schema extending the Campaign summary with Event ID, plain-text body, capped problem count, and update time in epoch milliseconds. */
export const campaignDetailOutputSchema = campaignSummaryOutputSchema.extend({
  eventId: z.string(),
  bodyText: z.string(),
  problemCount: z.number(),
  problemCountCapped: z.boolean(),
  updatedAt: z.number(),
});

/** Zod output schema for a Participant Field with its options, answer count, revision, and archive state. */
export const participantFieldOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  key: z.string(),
  label: z.string(),
  type: participantFieldTypeSchema,
  filledBy: z.enum(["participant", "admin"]),
  required: z.boolean(),
  options: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      removedAt: z.number().nullable(),
    }),
  ),
  order: z.number(),
  answerCount: z.number(),
  hasAnswers: z.boolean(),
  optionsRevision: z.number(),
  archivedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

/** Zod output schema for an audit log target with its before-and-after field changes. */
export const auditLogTargetOutputSchema = z.object({
  id: z.string(),
  registrationId: z.string().nullable(),
  label: z.string(),
  changes: z.array(
    z.object({
      field: z.string(),
      before: z.string().nullable(),
      after: z.string().nullable(),
    }),
  ),
});

/** Zod output schema for an audit log entry with actor, optional MCP client, action, targets (when `paginatedTargets` is true, fetch targets with `list_audit_log_targets`), and epoch-millisecond timestamp. */
export const auditLogEntryOutputSchema = z.object({
  id: z.string(),
  actorId: z.string(),
  actorName: z.string(),
  actorRole: z.enum(["admin", "helper"]),
  via: z.object({ kind: z.literal("mcp"), clientName: z.string() }).nullable(),
  action: z.string(),
  eventId: z.string().nullable(),
  eventName: z.string().nullable(),
  targets: z.array(auditLogTargetOutputSchema),
  paginatedTargets: z.boolean(),
  createdAt: z.number(),
});

/** Maps an Organisation document plus resolved icon and logo URLs to the MCP output shape, flattening publicDescription to plain text and treating a missing allowAiAssistants as true. */
export function organizationOutputFromDoc(
  org: Doc<"organizations"> & { readonly iconUrl: string | null; readonly logoUrl: string | null },
) {
  return {
    id: org._id,
    name: org.name,
    timeZone: org.timeZone,
    country: orgCountry(org),
    currency: CURRENCY_CODE,
    accentColor: org.accentColor ?? null,
    publicDescription: richTextToPlainText(org.publicDescription) || null,
    termsUrl: org.termsUrl ?? null,
    privacyUrl: org.privacyUrl ?? null,
    refundPolicyUrl: org.refundPolicyUrl ?? null,
    allowAiAssistants: org.allowAiAssistants !== false,
    links: org.links,
    iconUrl: org.iconUrl,
    logoUrl: org.logoUrl,
    updatedAt: org.updatedAt,
  };
}

type EventSummaryRow = FunctionReturnType<typeof api.events.queries.listPage>["page"][number];

/** Maps an Event row from `events/queries:listPage` to the MCP summary shape, including schedule strings, currency, spots remaining, the Check-in count, and creation time from `_creationTime`. */
export function eventSummaryFromDoc(event: EventSummaryRow) {
  return {
    id: event._id,
    slug: event.slug,
    name: event.name,
    status: event.status,
    isPublic: event.isPublic,
    publishedAt: event.publishedAt ?? null,
    location: event.location ?? null,
    ...eventScheduleIsoStrings(event),
    ticketPriceCents: event.ticketPriceCents,
    currency: CURRENCY_CODE,
    capacity: event.capacity,
    spotsRemaining: spotsRemaining(event),
    registeredCount: event.registeredCount,
    checkedInCount: event.checkedInCount,
    waitlistCount: event.waitlistCount,
    heldCount: event.heldCount,
    createdAt: event._creationTime,
    updatedAt: event.updatedAt,
  };
}

/** Maps a Registration row with its optional Ticket and field metadata to the MCP output shape, keying answers by Participant Field key with current option labels, falling back to field IDs and stored option labels when metadata is unavailable. */
export function registrationFromRow(
  row: Doc<"registrations"> & { ticket: Doc<"tickets"> | null },
  fields: readonly ParticipantFieldKeyRef[],
) {
  return {
    id: row._id,
    eventId: row.eventId,
    attendeeName: row.attendeeName,
    attendeeEmail: row.attendeeEmail,
    answers: participantAnswersByFieldKey(row.fieldValues, fields, "currentOption"),
    capacityReleasedAt: row.capacityReleasedAt ?? null,
    createdAt: row._creationTime,
    updatedAt: row.updatedAt,
    ticket: row.ticket
      ? {
          id: row.ticket._id,
          hasCheckIn: row.ticket.hasCheckIn,
          checkIns: row.ticket.checkIns,
          restriction: row.ticket.restriction ? { kind: row.ticket.restriction.kind } : null,
          updatedAt: row.ticket.updatedAt,
        }
      : null,
  };
}

function waitlistNotificationStatus(
  entry: Pick<Doc<"waitlistEntries">, "notificationQueuedAt" | "notifiedAt"> &
    WaitlistNotificationFailureSource,
): z.output<typeof waitlistNotificationStatusSchema> {
  if (entry.notifiedAt !== undefined) return "notified";

  if (entry.notificationQueuedAt !== undefined) return "queued";

  if (waitlistNotificationFailure(entry) !== null) return "failed";

  return "idle";
}

/** Maps a Waitlist Entry document to the MCP output shape, deriving notification status with precedence notified, queued, failed, then idle. */
export function waitlistEntryFromDoc(entry: Doc<"waitlistEntries">) {
  return {
    id: entry._id,
    eventId: entry.eventId,
    name: entry.name,
    email: entry.email,
    notificationStatus: waitlistNotificationStatus(entry),
    notificationQueuedAt: entry.notificationQueuedAt ?? null,
    notifiedAt: entry.notifiedAt ?? null,
    notificationError: waitlistNotificationError(entry),
    createdAt: entry._creationTime,
    updatedAt: entry.updatedAt,
  };
}

/** Maps a Discount Code document to the MCP output shape, normalising unset use cap and validity bounds to null. */
export function discountCodeFromDoc(code: Doc<"discountCodes">) {
  return {
    id: code._id,
    eventId: code.eventId,
    code: code.code,
    type: code.type,
    value: code.value,
    maxUses: code.maxUses ?? null,
    usedCount: code.usedCount,
    active: code.active,
    validFrom: code.validFrom ?? null,
    validUntil: code.validUntil ?? null,
    createdAt: code._creationTime,
    updatedAt: code.updatedAt,
  };
}

/** Maps a Participant Field document plus caller-computed hasAnswers to the MCP output shape, defaulting filledBy to participant and absent options to an empty list. */
export function participantFieldOutputFromDoc(
  field: Doc<"participantFields"> & { readonly hasAnswers: boolean },
) {
  return {
    id: field._id,
    eventId: field.eventId,
    key: field.key,
    label: field.label,
    type: field.type,
    filledBy: field.filledBy ?? "participant",
    required: field.required,
    options: (field.options ?? []).map((option) => ({
      id: option.id,
      label: option.label,
      removedAt: option.removedAt ?? null,
    })),
    order: field.order,
    answerCount: field.answerCount,
    hasAnswers: field.hasAnswers,
    optionsRevision: field.optionsRevision,
    archivedAt: field.archivedAt ?? null,
    createdAt: field._creationTime,
    updatedAt: field.updatedAt,
  };
}
