import { v, type Infer } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { loadCampaignDetail } from "@/convex/communications/campaigns";
import { getOrganization, type MemberContext } from "@/convex/lib/auth";
import { eventImageUrl } from "@/convex/lib/eventImages";
import { getEventWithMembership } from "@/convex/lib/events";
import { memberQuery, publicQuery } from "@/convex/lib/functions";
import { listParticipantFields } from "@/convex/lib/participantFields";
import { ticketForRegistration } from "@/convex/lib/registrations";
import { fieldAnswerLock } from "@/convex/participantFields";
import { paymentRow } from "@/convex/payments";
import { deriveWaitlistNotificationState } from "@/convex/waitlist";
import { aiAssistantsAllowed, MCP_SCOPES } from "@/shared/mcp";
import { CURRENCY_CODE } from "@/shared/money";
import {
  participantAnswersByFieldKey,
  type ParticipantFieldKeyRef,
} from "@/shared/participant-answers";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { orgCountry } from "@/shared/phone";
import { richTextToPlainText } from "@/shared/rich-text-plain-text";
import { spotsRemaining } from "@/shared/seats";

async function participantFieldKeyRefs(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<ParticipantFieldKeyRef[]> {
  const fields = await listParticipantFields(ctx, eventId);

  return fields.map((field) => ({
    id: field._id,
    key: field.key,
    archived: !isActiveParticipantField(field),
    options: (field.options ?? []).map((option) => ({ id: option.id, label: option.label })),
  }));
}

export const participantFieldKeysForEvent = memberQuery({
  permission: "participants:read",
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const id = ctx.db.normalizeId("events", eventId);

    if (!id) return null;

    const event = await getEventWithMembership(ctx, id);

    return event ? await participantFieldKeyRefs(ctx, event._id) : null;
  },
});

export const participantFieldKeysForRegistration = memberQuery({
  permission: "participants:read",
  args: { registrationId: v.string() },
  handler: async (ctx, { registrationId }) => {
    const id = ctx.db.normalizeId("registrations", registrationId);
    const registration = id ? await ctx.db.get("registrations", id) : null;

    if (!registration) return null;

    const event = await getEventWithMembership(ctx, registration.eventId);

    return event ? await participantFieldKeyRefs(ctx, event._id) : null;
  },
});

export const isAvailable = publicQuery({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const org = await getOrganization(ctx);

    return org !== null && aiAssistantsAllowed(org);
  },
});

export const callerContext = memberQuery({
  permission: "org:read",
  args: {},
  handler: (ctx) => ({
    org: {
      id: ctx.org._id,
      name: ctx.org.name,
      timeZone: ctx.org.timeZone,
      country: orgCountry(ctx.org),
      currency: CURRENCY_CODE,
    },
    role: ctx.role,
    userId: ctx.user._id,
    scopes: [...(ctx.mcpScopes ?? MCP_SCOPES)],
  }),
});

export const getEvent = memberQuery({
  permission: "events:read",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const eventId = ctx.db.normalizeId("events", id);

    if (!eventId) return null;

    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    return {
      id: event._id,
      slug: event.slug,
      name: event.name,
      status: event.status,
      isPublic: event.isPublic,
      publishedAt: event.publishedAt ?? null,
      description: richTextToPlainText(event.description) || null,
      location: event.location ?? null,
      latitude: event.latitude ?? null,
      longitude: event.longitude ?? null,
      startDate: event.startDate ?? null,
      endDate: event.endDate ?? null,
      startTime: event.startTime ?? null,
      endTime: event.endTime ?? null,
      contactEmail: event.contactEmail ?? null,
      ticketPriceCents: event.ticketPriceCents,
      currency: CURRENCY_CODE,
      capacity: event.capacity,
      spotsRemaining: spotsRemaining(event),
      allowMultipleRegistrationsPerEmail: event.allowMultipleRegistrationsPerEmail,
      allowlistOnly: event.allowlistOnly,
      waitlistConfirmationText: event.waitlistConfirmationText ?? null,
      imageUrl: await eventImageUrl(ctx, event),
      checkInSessions: event.checkInSessions.map((session) => ({
        id: session.id,
        name: session.name,
        checkedInCount: session.checkedInCount,
        deletingAt: session.deletingAt ?? null,
      })),
      activeCheckInSessionId: event.activeCheckInSessionId,
      registeredCount: event.registeredCount,
      checkedInCount: event.checkedInCount,
      waitlistCount: event.waitlistCount,
      heldCount: event.heldCount,
      createdAt: event._creationTime,
      updatedAt: event.updatedAt,
    };
  },
});

export const getRegistration = memberQuery({
  permission: "participants:read",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const registrationId = ctx.db.normalizeId("registrations", id);

    if (!registrationId) return null;

    const registration = await ctx.db.get("registrations", registrationId);

    if (!registration) return null;

    const event = await getEventWithMembership(ctx, registration.eventId);

    if (!event) return null;

    const [ticket, fields] = await Promise.all([
      ticketForRegistration(ctx, registration._id),
      participantFieldKeyRefs(ctx, registration.eventId),
    ]);

    return {
      id: registration._id,
      eventId: registration.eventId,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      answers: participantAnswersByFieldKey(registration.fieldValues, fields, "currentOption"),
      capacityReleasedAt: registration.capacityReleasedAt ?? null,
      createdAt: registration._creationTime,
      updatedAt: registration.updatedAt,
      ticket: ticket
        ? {
            id: ticket._id,
            hasCheckIn: ticket.hasCheckIn,
            checkIns: ticket.checkIns,
            restriction: ticket.restriction ? { kind: ticket.restriction.kind } : null,
            updatedAt: ticket.updatedAt,
          }
        : null,
    };
  },
});

export const getWaitlistEntry = memberQuery({
  permission: "waitlist:manage",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const entryId = ctx.db.normalizeId("waitlistEntries", id);

    if (!entryId) return null;

    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry) return null;

    const event = await getEventWithMembership(ctx, entry.eventId);

    if (!event) return null;

    const notificationState = deriveWaitlistNotificationState(entry);

    return {
      id: entry._id,
      eventId: entry.eventId,
      name: entry.name,
      email: entry.email,
      notificationStatus: notificationState.kind,
      notificationQueuedAt: entry.notificationQueuedAt ?? null,
      notifiedAt: entry.notifiedAt ?? null,
      notificationError: entry.notificationError ?? null,
      createdAt: entry._creationTime,
      updatedAt: entry.updatedAt,
    };
  },
});

export const getCheckout = memberQuery({
  permission: "payments:read",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const checkoutId = ctx.db.normalizeId("checkoutSessions", id);

    if (!checkoutId) return null;

    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return null;

    const event = await getEventWithMembership(ctx, checkout.eventId);

    if (!event && checkout.deletedEvent?.orgId !== ctx.org._id) return null;

    const [row, fields] = await Promise.all([
      paymentRow(ctx, checkout),
      participantFieldKeyRefs(ctx, checkout.eventId),
    ]);

    return {
      id: row._id,
      eventId: checkout.eventId,
      attendeeName: row.attendeeName,
      attendeeEmail: row.attendeeEmail,
      amountCents: row.amountCents,
      currency: CURRENCY_CODE,
      discount: row.discount,
      state: row.state,
      disputeStatus: row.disputeStatus,
      completedAt: row.completedAt,
      registrationId: checkout.detail.kind === "completed" ? checkout.detail.registrationId : null,
      stripePaymentIntentId: row.stripePaymentIntentId,
      stripeUrl: row.stripeUrl,
      answers: participantAnswersByFieldKey(checkout.fieldValues, fields, "storedAnswer"),
      expiresAt: checkout.expiresAt,
      createdAt: row._creationTime,
      updatedAt: checkout.updatedAt,
    };
  },
});

export const getDiscountCode = memberQuery({
  permission: "discounts:manage",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const discountCodeId = ctx.db.normalizeId("discountCodes", id);

    if (!discountCodeId) return null;

    const code = await ctx.db.get("discountCodes", discountCodeId);

    if (!code) return null;

    const event = await getEventWithMembership(ctx, code.eventId);

    if (!event) return null;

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
  },
});

export const getCampaign = memberQuery({
  permission: "campaigns:manage",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const campaignId = ctx.db.normalizeId("emailCampaigns", id);

    if (!campaignId) return null;

    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign) return null;

    const event = await getEventWithMembership(ctx, campaign.eventId);

    if (!event) return null;

    const detail = await loadCampaignDetail(ctx, campaign);

    if (!detail) return null;

    return {
      id: detail.campaign._id,
      eventId: detail.campaign.eventId,
      subject: detail.campaign.subject,
      bodyText: richTextToPlainText(detail.campaign.body),
      status: detail.campaign.status,
      recipientCount: detail.campaign.recipientCount,
      scheduledFor: detail.campaign.scheduledFor ?? null,
      sentAt: detail.campaign.sentAt ?? null,
      problemCount: detail.problemCount,
      problemCountCapped: detail.problemCountCapped,
      createdAt: detail.campaign._creationTime,
      updatedAt: detail.campaign.updatedAt,
    };
  },
});

export const getParticipantField = memberQuery({
  permission: "participants:read",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const fieldId = ctx.db.normalizeId("participantFields", id);

    if (!fieldId) return null;

    const field = await ctx.db.get("participantFields", fieldId);

    if (!field) return null;

    const event = await getEventWithMembership(ctx, field.eventId);

    if (!event) return null;

    const hasAnswers = await fieldAnswerLock(ctx, field.eventId);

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
      hasAnswers: hasAnswers(field),
      optionsRevision: field.optionsRevision,
      archivedAt: field.archivedAt ?? null,
      createdAt: field._creationTime,
      updatedAt: field.updatedAt,
    };
  },
});

const mcpIdTable = v.union(
  v.literal("events"),
  v.literal("registrations"),
  v.literal("participantFields"),
  v.literal("discountCodes"),
  v.literal("waitlistEntries"),
  v.literal("emailCampaigns"),
  v.literal("tickets"),
  v.literal("auditLog"),
);

export type McpIdTable = Infer<typeof mcpIdTable>;

const mcpIdLookup = v.object({ arg: v.string(), table: mcpIdTable, id: v.string() });

type McpIdLookupCtx = QueryCtx & Pick<MemberContext, "org" | "can">;

async function eventVisible(ctx: McpIdLookupCtx, eventId: Id<"events">): Promise<boolean> {
  const event = await ctx.db.get("events", eventId);

  return event?.orgId === ctx.org._id && (await getEventWithMembership(ctx, eventId)) !== null;
}

async function mcpIdVisible(
  ctx: McpIdLookupCtx,
  { table, id }: Infer<typeof mcpIdLookup>,
): Promise<boolean> {
  if (table === "events") {
    const eventId = ctx.db.normalizeId("events", id);

    return eventId !== null && (await eventVisible(ctx, eventId));
  }

  if (table === "auditLog") {
    const entryId = ctx.db.normalizeId("auditLog", id);
    const entry = entryId === null ? null : await ctx.db.get("auditLog", entryId);

    return entry?.orgId === ctx.org._id;
  }

  const docId = ctx.db.normalizeId(table, id);
  const doc = docId === null ? null : await ctx.db.get(table, docId);

  return doc !== null && (await eventVisible(ctx, doc.eventId));
}

export const findMissingId = memberQuery({
  permission: "org:read",
  args: { ids: v.array(mcpIdLookup) },
  returns: v.union(mcpIdLookup, v.null()),
  handler: async (ctx, { ids }) => {
    for (const lookup of ids) {
      if (!(await mcpIdVisible(ctx, lookup))) return lookup;
    }

    return null;
  },
});
