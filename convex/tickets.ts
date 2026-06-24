import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { requireMembership } from "./lib/auth";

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
      org: { name: org.name, accentColor: org.accentColor },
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
      status: registration.status,
      checkedInAt: ticket.checkedInAt,
    };
  },
});

export const checkIn = mutation({
  args: { checkInToken: v.string() },
  handler: async (ctx, { checkInToken }) => {
    const { ticket, registration, event, membership } = await organiserTicketByCheckInToken(
      ctx,
      checkInToken,
    );
    if (registration.status === "cancelled")
      throw new ConvexError("This registration was cancelled");
    if (ticket.checkedInAt) return { alreadyCheckedIn: true, checkedInAt: ticket.checkedInAt };
    const now = Date.now();
    await ctx.db.patch(ticket._id, {
      checkedInAt: now,
      checkedInBy: membership._id,
      updatedAt: now,
    });
    await ctx.db.patch(event._id, {
      checkedInCount: event.checkedInCount + 1,
      updatedAt: now,
    });
    return { alreadyCheckedIn: false, checkedInAt: now };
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
    const now = Date.now();
    const wasCheckedIn = ticket.checkedInAt !== undefined;
    await ctx.db.patch(ticketId, {
      checkedInAt: undefined,
      checkedInBy: undefined,
      updatedAt: now,
    });
    if (wasCheckedIn) {
      await ctx.db.patch(event._id, {
        checkedInCount: Math.max(0, event.checkedInCount - 1),
        updatedAt: now,
      });
    }
  },
});
