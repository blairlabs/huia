import { listParticipantFields } from "@/convex/lib/participantFields";
import { v, ConvexError } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { action, internalQuery, mutation, query } from "@/convex/_generated/server";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { requireAdmin } from "@/convex/lib/auth";
import { requireEventWithMembership } from "@/convex/lib/events";
import { checkInTicket, undoTicketCheckIn, type CheckInOutcome } from "@/convex/lib/checkIn";
import {
  sendConfirmationResend,
  type ConfirmationResendTarget,
} from "@/convex/lib/confirmationResends";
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

async function getTicketForAccessToken(ctx: QueryCtx, accessToken: string) {
  return await ctx.db
    .query("tickets")
    .withIndex("by_access_token", (q) => q.eq("accessToken", accessToken))
    .unique();
}

// eslint-disable-next-line @convex-dev/require-access-control -- Holding the ticket access token is the only credential for the public ticket page.
export const getByAccessToken = query({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    const ticket = await getTicketForAccessToken(ctx, accessToken);

    if (!ticket) return null;
    const registration = await ctx.db.get("registrations", ticket.registrationId);
    const event = registration ? await ctx.db.get("events", registration.eventId) : null;
    const org = event ? await ctx.db.get("organizations", event.orgId) : null;

    if (!registration || !event || !org) return null;

    const fields = await listParticipantFields(ctx, event._id);

    const publicIds = new Set(
      fields.filter((field) => field.filledBy !== "admin").map((field) => String(field._id)),
    );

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
      checkedInAt: ticket.checkIn.kind === "checked-in" ? ticket.checkIn.at : null,
    };
  },
});

export const resendTarget = internalQuery({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    const ticket = await getTicketForAccessToken(ctx, accessToken);

    if (!ticket) throw new ConvexError("Ticket not found");
    const registration = await ctx.db.get("registrations", ticket.registrationId);

    if (!registration) throw new ConvexError("Registration not found");

    return {
      eventId: ticket.eventId,
      email: registration.attendeeEmail,
      accessToken,
    };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- Holding the ticket access token is the only credential for the public ticket page.
export const resendConfirmation = action({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }): Promise<ConfirmationSendResult> => {
    const target: ConfirmationResendTarget = await ctx.runQuery(internal.tickets.resendTarget, {
      accessToken,
    });

    return await sendConfirmationResend(ctx, target);
  },
});

export const rollingQrTicket = internalQuery({
  args: { accessToken: v.string() },
  returns: v.union(
    v.null(),
    v.object({ ticketId: v.id("tickets"), totpSecret: v.string(), checkedIn: v.boolean() }),
  ),
  handler: async (ctx, { accessToken }) => {
    const ticket = await getTicketForAccessToken(ctx, accessToken);

    if (!ticket) return null;

    if (ticket.restriction) return null;

    return {
      ticketId: ticket._id,
      totpSecret: ticket.totpSecret,
      checkedIn: ticket.checkIn.kind === "checked-in",
    };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- Holding the ticket access token is the only credential for the public ticket page.
export const issueRollingQrPayload = action({
  args: { accessToken: v.string() },
  returns: v.object({
    payload: v.union(v.string(), v.null()),
    expiresAt: v.union(v.number(), v.null()),
    serverTime: v.number(),
  }),
  handler: async (
    ctx,
    { accessToken },
  ): Promise<{
    payload: string | null;
    expiresAt: number | null;
    serverTime: number;
  }> => {
    const ticket: { ticketId: Id<"tickets">; totpSecret: string; checkedIn: boolean } | null =
      await ctx.runQuery(internal.tickets.rollingQrTicket, { accessToken });

    if (!ticket) throw new ConvexError("Ticket not found");

    const serverTime = Date.now();

    if (ticket.checkedIn) {
      return { payload: null, expiresAt: null, serverTime };
    }

    const otp = await generateTotp(ticket.totpSecret, serverTime);

    return {
      payload: rollingTicketPayload(ticket.ticketId, otp),
      expiresAt: totpExpiresAt(serverTime),
      serverTime,
    };
  },
});

async function requireOrganiserForTicket(ctx: QueryCtx | MutationCtx, ticket: Doc<"tickets">) {
  const event = await ctx.db.get("events", ticket.eventId);

  if (!event) throw new ConvexError("Ticket not found");
  const membership = await requireAdmin(ctx, event.orgId);

  return { event, membership };
}

async function requireOrganiserForRollingPayload(
  ctx: MutationCtx,
  eventId: Id<"events">,
  payload: string,
) {
  const parsed = parseRollingTicketPayload(payload);
  const ticketId = ctx.db.normalizeId("tickets", parsed.ticketId);

  if (!ticketId) throw new ConvexError("Invalid ticket QR code");

  const ticket = await ctx.db.get("tickets", ticketId);

  if (!ticket) throw new ConvexError("Ticket not found");

  if (ticket.eventId !== eventId) throw new ConvexError("Ticket is for another event");

  const { event, membership } = await requireOrganiserForTicket(ctx, ticket);
  const isValid = await verifyTotp(ticket.totpSecret, parsed.otp, Date.now());

  if (!isValid) throw new ConvexError("Ticket QR code has expired");

  return { ticket, event, membership };
}

function checkInResponse(outcome: CheckInOutcome) {
  return {
    alreadyCheckedIn: outcome.kind === "already-checked-in",
    checkedInAt: outcome.checkedInAt,
  };
}

export const checkInWithRollingQr = mutation({
  args: { eventId: v.id("events"), payload: v.string() },
  handler: async (ctx, { eventId, payload }) => {
    const { ticket, event, membership } = await requireOrganiserForRollingPayload(
      ctx,
      eventId,
      payload,
    );

    const transition = await checkInTicket(ctx, ticket, event, membership._id);

    return checkInResponse(transition);
  },
});

export const checkInByTicketId = mutation({
  args: { eventId: v.id("events"), ticketId: v.id("tickets") },
  handler: async (ctx, { eventId, ticketId }) => {
    const ticket = await ctx.db.get("tickets", ticketId);

    if (!ticket) throw new ConvexError("Ticket not found");

    if (ticket.eventId !== eventId) throw new ConvexError("Ticket is for another event");

    const { event, membership } = await requireOrganiserForTicket(ctx, ticket);
    const transition = await checkInTicket(ctx, ticket, event, membership._id);

    return checkInResponse(transition);
  },
});

export const undoCheckIn = mutation({
  args: { ticketId: v.id("tickets") },
  handler: async (ctx, { ticketId }) => {
    const ticket = await ctx.db.get("tickets", ticketId);

    if (!ticket) throw new ConvexError("Ticket not found");
    const event = await requireEventWithMembership(ctx, ticket.eventId);
    await undoTicketCheckIn(ctx, ticket, event);
  },
});
