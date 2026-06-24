import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireMembership } from "./lib/auth";

/** At-a-glance counts for a single event. */
export const forEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event) return null;
    await requireMembership(ctx, event.orgId);

    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect();
    const active = registrations.filter((r) => r.status === "registered");

    const tickets = await ctx.db
      .query("tickets")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect();
    const checkedIn = tickets.filter((t) => t.checkedInAt !== undefined).length;

    return {
      registrations: active.length,
      cancelled: registrations.length - active.length,
      checkedIn,
      attendanceRate: active.length ? checkedIn / active.length : 0,
    };
  },
});

/** Cross-event overview for an organisation dashboard. */
export const forOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireMembership(ctx, orgId);
    const events = await ctx.db
      .query("events")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();

    let totalRegistrations = 0;
    let totalCheckedIn = 0;
    for (const event of events) {
      const regs = await ctx.db
        .query("registrations")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .collect();
      totalRegistrations += regs.filter((r) => r.status === "registered").length;
      const tickets = await ctx.db
        .query("tickets")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .collect();
      totalCheckedIn += tickets.filter((t) => t.checkedInAt).length;
    }
    return {
      events: events.length,
      publishedEvents: events.filter((e) => e.status === "published").length,
      totalRegistrations,
      totalCheckedIn,
    };
  },
});
