import { readCheckInCounts, sessionCheckedInCount } from "@/convex/lib/checkInCounts";
import { withRegistrationCounts } from "@/convex/lib/registrationCounts";
import { v } from "convex/values";
import type { Infer } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { loadCampaignDetail } from "@/convex/communications/campaigns";
import { getOrganization } from "@/convex/lib/auth";
import type { MemberContext } from "@/convex/lib/auth";
import { eventImageUrl } from "@/convex/lib/eventImages";
import { getEventWithMembership } from "@/convex/lib/events";
import { memberQuery, publicQuery } from "@/convex/lib/functions";
import { listParticipantFields } from "@/convex/lib/participantFields";
import { ticketForRegistration } from "@/convex/lib/registrations";
import { fieldAnswerLock } from "@/convex/participantFields";
import { paymentRow } from "@/convex/payments";
import { waitlistEntrySnapshot } from "@/convex/waitlist";
import { eventScheduleIsoStrings } from "@/shared/event-schedule";
import { aiAssistantsAllowed, MCP_SCOPES } from "@/shared/mcp";
import { CURRENCY_CODE } from "@/shared/money";
import { participantAnswersByFieldKey } from "@/shared/participant-answers";
import type { ParticipantFieldKeyRef } from "@/shared/participant-answers";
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

/** Awaits `read` and returns its document when that document's Event is visible to the caller's Membership, or `null`. */
async function getChildWithMembership<D extends { eventId: Id<"events"> }>(
  ctx: QueryCtx & Pick<MemberContext, "org" | "can">,
  read: Promise<D | null> | null,
): Promise<D | null> {
  const doc = await read;

  return doc && (await getEventWithMembership(ctx, doc.eventId)) ? doc : null;
}

/** List an Event's Participant Field key references for MCP callers, or return null if the Event is missing or hidden from the caller's role. */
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

/** List the Event's Participant Field key references for a Registration, or return null if the Registration or Event is missing or hidden. */
export const participantFieldKeysForRegistration = memberQuery({
  permission: "participants:read",
  args: { registrationId: v.string() },
  handler: async (ctx, { registrationId }) => {
    const id = ctx.db.normalizeId("registrations", registrationId);

    const registration = await getChildWithMembership(ctx, id && ctx.db.get("registrations", id));

    return registration ? await participantFieldKeyRefs(ctx, registration.eventId) : null;
  },
});

/** Report whether the Organisation exists and allows AI assistants to connect via MCP. */
export const isAvailable = publicQuery({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const org = await getOrganization(ctx);

    return org !== null && aiAssistantsAllowed(org);
  },
});

/** Return the Organisation metadata, Membership role, user ID, and granted MCP scopes for the authenticated caller, defaulting scopes to all MCP scopes for session callers. */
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

/** Fetch an Event snapshot by raw ID string for MCP callers, or return null if the ID is invalid, missing, or a Draft hidden from Helpers. */
export const getEvent = memberQuery({
  permission: "events:read",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const eventId = ctx.db.normalizeId("events", id);

    if (!eventId) return null;

    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    const [checkIns, counted] = await Promise.all([
      readCheckInCounts(ctx, event._id),
      withRegistrationCounts(ctx, event),
    ]);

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
      ...eventScheduleIsoStrings(event),
      contactEmail: event.contactEmail ?? null,
      ticketPriceCents: event.ticketPriceCents,
      currency: CURRENCY_CODE,
      capacity: event.capacity,
      spotsRemaining: spotsRemaining(counted),
      allowMultipleRegistrationsPerEmail: event.allowMultipleRegistrationsPerEmail,
      allowlistOnly: event.allowlistOnly,
      waitlistConfirmationText: event.waitlistConfirmationText ?? null,
      imageUrl: await eventImageUrl(ctx, event),
      checkInSessions: event.checkInSessions.map((session) => ({
        id: session.id,
        name: session.name,
        checkedInCount: sessionCheckedInCount(checkIns, session.id),
        deletingAt: session.deletingAt ?? null,
      })),
      activeCheckInSessionId: event.activeCheckInSessionId,
      registeredCount: counted.registeredCount,
      checkedInCount: checkIns.checkedInCount,
      waitlistCount: counted.waitlistCount,
      heldCount: counted.heldCount,
      createdAt: event._creationTime,
      updatedAt: event.updatedAt,
    };
  },
});

/** Fetch a Registration with its Ticket summary and current Participant Field answers by ID, or return null if missing or its Event is hidden. */
export const getRegistration = memberQuery({
  permission: "participants:read",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const registrationId = ctx.db.normalizeId("registrations", id);

    const registration = await getChildWithMembership(
      ctx,
      registrationId && ctx.db.get("registrations", registrationId),
    );

    if (!registration) return null;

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

/** Fetch a Waitlist Entry snapshot by ID, or return null if the ID is invalid, missing, or its Event is hidden from the caller. */
export const getWaitlistEntry = memberQuery({
  permission: "waitlist:manage",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const entryId = ctx.db.normalizeId("waitlistEntries", id);

    const entry = await getChildWithMembership(
      ctx,
      entryId && ctx.db.get("waitlistEntries", entryId),
    );

    if (!entry) return null;

    return waitlistEntrySnapshot(entry);
  },
});

/** Fetch a paid Checkout snapshot by ID, including retained deleted-Event records belonging to the Organisation, or return null if missing or inaccessible. */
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

/** Fetch a Discount Code by ID, or return null if the ID is invalid, missing, or its Event is hidden from the caller. */
export const getDiscountCode = memberQuery({
  permission: "discounts:manage",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const discountCodeId = ctx.db.normalizeId("discountCodes", id);

    const code = await getChildWithMembership(
      ctx,
      discountCodeId && ctx.db.get("discountCodes", discountCodeId),
    );

    if (!code) return null;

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

/** Fetch a Campaign summary with plain-text body and capped problem count by ID, or return null if missing or its Event is hidden. */
export const getCampaign = memberQuery({
  permission: "campaigns:manage",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const campaignId = ctx.db.normalizeId("emailCampaigns", id);

    const campaign = await getChildWithMembership(
      ctx,
      campaignId && ctx.db.get("emailCampaigns", campaignId),
    );

    if (!campaign) return null;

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

/** Fetch a Participant Field definition with option lock state by ID, or return null if missing or its Event is hidden from the caller. */
export const getParticipantField = memberQuery({
  permission: "participants:read",
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const fieldId = ctx.db.normalizeId("participantFields", id);

    const field = await getChildWithMembership(
      ctx,
      fieldId && ctx.db.get("participantFields", fieldId),
    );

    if (!field) return null;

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

/** Table names whose document IDs can be validated via `findMissingId`. */
export type McpIdTable = Infer<typeof mcpIdTable>;

const mcpIdLookup = v.object({ arg: v.string(), table: mcpIdTable, id: v.string() });

/** Return the first MCP ID lookup entry whose string does not normalize to a valid Convex ID for its table, or null when all IDs are well-formed. */
export const findMissingId = memberQuery({
  permission: "org:read",
  args: { ids: v.array(mcpIdLookup) },
  returns: v.union(mcpIdLookup, v.null()),
  handler: (ctx, { ids }) =>
    ids.find(({ table, id }) => ctx.db.normalizeId(table, id) === null) ?? null,
});
