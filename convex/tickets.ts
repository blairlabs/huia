import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { requireEventWithMembership } from "@/convex/lib/events";
import { checkInTicket, undoTicketCheckIn } from "./lib/checkIn";
import { sendConfirmationResend, type ConfirmationResendTarget } from "./lib/confirmationResends";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import { getIconUrl } from "@/convex/organizations";
import {
  generateTotp,
  parseRollingTicketPayload,
  rollingTicketPayload,
  totpExpiresAt,
  verifyTotp,
} from "./lib/totp";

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

    return {
      registration,
      event: {
        name: event.name,
        location: event.location,
        startDate: event.startDate,
        endDate: event.endDate,
      },
      org: {
        _id: org._id,
        name: org.name,
        accentColor: org.accentColor,
        iconUrl: await getIconUrl(ctx, org),
      },
      checkedInAt: ticket.checkedInAt ?? null,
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

// eslint-disable-next-line @convex-dev/require-access-control -- Holding the ticket access token is the only credential for the public ticket page.
export const issueRollingQrPayload = query({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    const ticket = await getTicketForAccessToken(ctx, accessToken);

    if (!ticket) throw new ConvexError("Ticket not found");

    if (ticket.checkedInAt !== undefined) {
      return {
        payload: null,
        expiresAt: null,
        serverTime: Date.now(),
      };
    }

    const serverTime = Date.now();
    const otp = await generateTotp(ticket.totpSecret, serverTime);

    return {
      payload: rollingTicketPayload(ticket._id, otp),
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

export const checkInWithRollingQr = mutation({
  args: { eventId: v.id("events"), payload: v.string() },
  handler: async (ctx, { eventId, payload }) => {
    const { ticket, event, membership } = await requireOrganiserForRollingPayload(
      ctx,
      eventId,
      payload,
    );

    const transition = await checkInTicket(ctx, ticket, event, membership._id);

    if (transition.kind === "already-checked-in") {
      return { alreadyCheckedIn: true, checkedInAt: transition.checkedInAt };
    }

    if (transition.kind !== "checked-in") throw new ConvexError("Check-in did not record a time");

    return { alreadyCheckedIn: false, checkedInAt: transition.checkedInAt };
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

    if (transition.kind === "already-checked-in") {
      return { alreadyCheckedIn: true, checkedInAt: transition.checkedInAt };
    }

    if (transition.kind !== "checked-in") throw new ConvexError("Check-in did not record a time");

    return { alreadyCheckedIn: false, checkedInAt: transition.checkedInAt };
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
