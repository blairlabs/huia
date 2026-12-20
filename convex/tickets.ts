import { listParticipantFields } from "@/convex/lib/participantFields";
import { v, ConvexError } from "convex/values";
import { Result } from "effect";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import { requireEventWithMembership } from "@/convex/lib/events";
import { memberMutation, ticketAction, ticketQuery } from "@/convex/lib/functions";
import {
  checkInTicket,
  ticketCheckInRefusalMessage,
  undoTicketCheckIn,
} from "@/convex/lib/checkIn";
import type { TicketCheckInResult } from "@/convex/lib/checkIn";
import {
  confirmationResendFailureMessage,
  sendConfirmationResend,
} from "@/convex/lib/confirmationResends";
import { completedCheckoutForRegistration } from "@/convex/lib/receiptLookup";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { sendAttemptIdSchema } from "@/shared/send-attempt-id";
import {
  getActiveCheckInSession,
  isTicketCheckedInForSession,
  ticketCheckInForSession,
} from "@/shared/check-in-sessions";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import { getIconUrl } from "@/convex/organizations";
import { eventSchedule } from "@/shared/event-schedule";
import { isPublicEventStatus } from "@/shared/event-status";
import {
  generateTotp,
  parseRollingTicketPayload,
  rollingTicketPayload,
  totpExpiresAt,
  verifyTotp,
} from "@/convex/lib/totp";

/** Fetch a Ticket's public view by access token, excluding admin-only Participant Fields and non-public Event slugs, or `null` if not found. */
export const getByAccessToken = ticketQuery({
  args: {},
  handler: async (ctx) => {
    const { ticket } = ctx;

    if (!ticket) return null;
    const registration = await ctx.db.get("registrations", ticket.registrationId);
    const event = registration ? await ctx.db.get("events", registration.eventId) : null;
    const org = event ? await ctx.db.get("organizations", event.orgId) : null;

    if (!registration || !event || !org) return null;

    const fields = await listParticipantFields(ctx, event._id);

    const publicIds = new Set(
      fields.filter((field) => field.filledBy !== "admin").map((field) => String(field._id)),
    );

    const activeSession = getActiveCheckInSession(event);
    const activeCheckIn = ticketCheckInForSession(ticket.checkIns, activeSession.id);

    const checkout = await completedCheckoutForRegistration(ctx, registration._id);

    return {
      registration: {
        ...registration,
        fieldValues: Object.fromEntries(
          Object.entries(registration.fieldValues).filter(([id]) => publicIds.has(id)),
        ),
      },
      event: {
        name: event.name,
        slug: isPublicEventStatus(event.status) ? event.slug : null,
        location: event.location,
        ...eventSchedule(event),
      },
      org: {
        _id: org._id,
        name: org.name,
        timeZone: org.timeZone,
        accentColor: org.accentColor,
        links: org.links,
        iconUrl: await getIconUrl(ctx, org),
      },
      restriction: ticket.restriction?.kind ?? null,
      checkedInAt: activeCheckIn ? activeCheckIn.at : null,
      hasPaymentReceipt:
        checkout !== null &&
        checkout.amountCents > 0 &&
        checkout.stripePaymentIntentId !== undefined,
    };
  },
});

/**
 * Re-send the confirmation email for the Ticket addressed by `accessToken`, enforcing resend cooldown and daily limits. A retry with the same `requestId` reuses the first reservation, so it spends no further slot and Resend dedupes the email.
 *
 * @throws {ConvexError} When `requestId` is not a UUID, the resend is refused by its cooldown or 24-hour cap, the Event is gone, or the email could not be handed off.
 */
export const resendConfirmation = ticketAction({
  args: { requestId: v.string() },
  handler: async (ctx, args): Promise<ConfirmationSendResult> => {
    const sent = await sendConfirmationResend(ctx, {
      eventId: ctx.ticket.eventId,
      email: ctx.registration.attendeeEmail,
      accessToken: ctx.ticket.accessToken,
      requestId: parseOrThrow(sendAttemptIdSchema, args.requestId),
    });

    if (Result.isFailure(sent)) {
      throw new ConvexError(confirmationResendFailureMessage(sent.failure));
    }

    return sent.success;
  },
});

/** Issue a Rolling QR code payload and expiry timestamp for an unrestricted Ticket, returning `null` payload and expiry if already checked into the active Check-in session. */
export const issueRollingQrPayload = ticketAction({
  args: {},
  returns: v.object({
    payload: v.union(v.string(), v.null()),
    expiresAt: v.union(v.number(), v.null()),
    serverTime: v.number(),
  }),
  handler: async (
    ctx,
  ): Promise<{
    payload: string | null;
    expiresAt: number | null;
    serverTime: number;
  }> => {
    if (ctx.ticket.restriction) throw new ConvexError("Ticket not found");

    const serverTime = Date.now();
    const activeSession = getActiveCheckInSession(ctx.event);

    if (isTicketCheckedInForSession(ctx.ticket.checkIns, activeSession.id)) {
      return { payload: null, expiresAt: null, serverTime };
    }

    const otp = await generateTotp(ctx.ticket.totpSecret, serverTime);

    return {
      payload: rollingTicketPayload(ctx.ticket._id, otp),
      expiresAt: totpExpiresAt(serverTime),
      serverTime,
    };
  },
});

async function requireMemberEventForRollingPayload(
  ctx: MutationCtx & Pick<MemberContext, "org" | "can">,
  eventId: Id<"events">,
  payload: string,
) {
  const parsed = parseRollingTicketPayload(payload);

  if (Result.isFailure(parsed)) throw new ConvexError("Invalid ticket QR code");

  const ticketId = ctx.db.normalizeId("tickets", parsed.success.ticketId);

  if (!ticketId) throw new ConvexError("Invalid ticket QR code");

  const ticket = await ctx.db.get("tickets", ticketId);

  if (!ticket) throw new ConvexError("Ticket not found");

  if (ticket.eventId !== eventId) throw new ConvexError("Ticket is for another event");

  const event = await requireEventWithMembership(ctx, ticket.eventId);
  const isValid = await verifyTotp(ticket.totpSecret, parsed.success.otp, Date.now());

  if (!isValid) throw new ConvexError("Ticket QR code has expired");

  return { ticket, event };
}

function checkInResponse(outcome: TicketCheckInResult) {
  return {
    alreadyCheckedIn: outcome.kind === "already-checked-in",
    checkedInAt: outcome.checkedInAt,
    sessionId: outcome.sessionId,
    sessionName: outcome.sessionName,
    isMultiSession: outcome.isMultiSession,
  };
}

function assertExpectedActiveSession(
  event: Pick<Doc<"events">, "activeCheckInSessionId" | "checkInSessions">,
  expectedSessionId: string | undefined,
): void {
  if (expectedSessionId !== undefined && expectedSessionId !== event.activeCheckInSessionId) {
    const active = getActiveCheckInSession(event);

    throw new ConvexError(
      `The active check-in session is now "${active.name}" (id ${active.id}). Try again.`,
    );
  }
}

/**
 * Check in a Ticket for an Event by validating its Rolling QR code payload and optional `expectedSessionId`.
 *
 * @throws {ConvexError} When the QR code is invalid or expired, the Ticket is for another Event, the active session changed, or the Ticket is void or suspended, so no audit entry is recorded.
 */
export const checkInWithRollingQr = memberMutation({
  permission: "check-in:perform",
  audit: { action: "Checked in ticket", table: "tickets" },
  args: {
    eventId: v.id("events"),
    payload: v.string(),
    expectedSessionId: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, payload, expectedSessionId }) => {
    const { ticket, event } = await requireMemberEventForRollingPayload(ctx, eventId, payload);
    assertExpectedActiveSession(event, expectedSessionId);
    const checkedIn = await checkInTicket(ctx, ticket, event, ctx.membership._id);

    if (Result.isFailure(checkedIn)) {
      throw new ConvexError(ticketCheckInRefusalMessage(checkedIn.failure));
    }

    return checkInResponse(checkedIn.success);
  },
});

/**
 * Manually check in a Ticket for an Event by ticket ID for the active Check-in session, optionally guarding against a changed `expectedSessionId`.
 *
 * @throws {ConvexError} When the Ticket is missing or for another Event, the active session changed, or the Ticket is void or suspended, so no audit entry is recorded.
 */
export const checkInByTicketId = memberMutation({
  permission: "check-in:perform",
  audit: { action: "Checked in ticket", table: "tickets" },
  args: {
    eventId: v.id("events"),
    ticketId: v.id("tickets"),
    expectedSessionId: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, ticketId, expectedSessionId }) => {
    const ticket = await ctx.db.get("tickets", ticketId);

    if (!ticket) throw new ConvexError("Ticket not found");

    if (ticket.eventId !== eventId) throw new ConvexError("Ticket is for another event");

    const event = await requireEventWithMembership(ctx, ticket.eventId);
    assertExpectedActiveSession(event, expectedSessionId);
    const checkedIn = await checkInTicket(ctx, ticket, event, ctx.membership._id);

    if (Result.isFailure(checkedIn)) {
      throw new ConvexError(ticketCheckInRefusalMessage(checkedIn.failure));
    }

    return checkInResponse(checkedIn.success);
  },
});

/**
 * Undo a Ticket's Check-in for the Event's active Check-in session, optionally guarding against a changed `expectedSessionId`.
 *
 * @throws {ConvexError} When the Ticket is missing, the active session changed, or a void or suspended Ticket is checked into the session, so no audit entry is recorded.
 */
export const undoCheckIn = memberMutation({
  permission: "check-in:undo",
  audit: { action: "Undid check-in", table: "tickets" },
  args: { ticketId: v.id("tickets"), expectedSessionId: v.optional(v.string()) },
  handler: async (ctx, { ticketId, expectedSessionId }) => {
    const ticket = await ctx.db.get("tickets", ticketId);

    if (!ticket) throw new ConvexError("Ticket not found");
    const event = await requireEventWithMembership(ctx, ticket.eventId);
    assertExpectedActiveSession(event, expectedSessionId);
    const outcome = await undoTicketCheckIn(ctx, ticket, event);

    if (Result.isFailure(outcome)) {
      throw new ConvexError(ticketCheckInRefusalMessage(outcome.failure));
    }

    return { undone: outcome.success.kind === "undone" };
  },
});
