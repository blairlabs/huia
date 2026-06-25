import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { requireMembership } from "./lib/auth";
import { setTicketCheckedIn } from "./lib/checkIn";
import { getLogoUrl } from "./organizations";

export const getByAccessToken = query({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_access_token", (q) => q.eq("accessToken", accessToken))
      .unique();
    if (!ticket) return null;
    const registration = await ctx.db.get(ticket.registrationId);
    const event = registration ? await ctx.db.get(registration.eventId) : null;
    const org = event ? await ctx.db.get(event.orgId) : null;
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
        logoUrl: await getLogoUrl(ctx, org),
      },
      checkInToken: ticket.checkInToken,
      checkedInAt: ticket.checkedInAt ?? null,
    };
  },
});

async function organiserTicketByCheckInToken(ctx: QueryCtx, checkInToken: string) {
  const ticket = await ctx.db
    .query("tickets")
    .withIndex("by_check_in_token", (q) => q.eq("checkInToken", checkInToken))
    .unique();
  if (!ticket) throw new ConvexError("Ticket not found");
  const registration = await ctx.db.get(ticket.registrationId);
  const event = registration ? await ctx.db.get(registration.eventId) : null;
  if (!registration || !event) throw new ConvexError("Ticket not found");
  const membership = await requireMembership(ctx, event.orgId);
  return { ticket, registration, event, membership };
}

export const lookupByCheckInToken = query({
  args: { checkInToken: v.string() },
  handler: async (ctx, { checkInToken }) => {
    const { ticket, registration } = await organiserTicketByCheckInToken(ctx, checkInToken);
    return {
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      checkedInAt: ticket.checkedInAt,
    };
  },
});

export const checkIn = mutation({
  args: { checkInToken: v.string() },
  handler: async (ctx, { checkInToken }) => {
    const { ticket, event, membership } = await organiserTicketByCheckInToken(ctx, checkInToken);
    if (ticket.checkedInAt) return { alreadyCheckedIn: true, checkedInAt: ticket.checkedInAt };
    const checkedInAt = await setTicketCheckedIn(ctx, ticket, event, true, membership._id);
    return { alreadyCheckedIn: false, checkedInAt: checkedInAt! };
  },
});

export const undoCheckIn = mutation({
  args: { ticketId: v.id("tickets") },
  handler: async (ctx, { ticketId }) => {
    const ticket = await ctx.db.get(ticketId);
    if (!ticket) throw new ConvexError("Ticket not found");
    const event = await ctx.db.get(ticket.eventId);
    if (!event) throw new ConvexError("Event not found");
    await requireMembership(ctx, event.orgId);
    await setTicketCheckedIn(ctx, ticket, event, false);
  },
});
