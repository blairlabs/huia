import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { requireMembership } from "./lib/auth";
import { LIST_LIMIT } from "./lib/limits";
import { randomToken } from "./lib/tokens";

const answerValue = v.union(v.string(), v.boolean(), v.null());

export const register = mutation({
  args: {
    orgSlug: v.string(),
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
  },
  handler: async (ctx, args) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", args.orgSlug))
      .unique();
    if (!org) throw new ConvexError("Event not found");
    const event = await ctx.db
      .query("events")
      .withIndex("by_org_and_slug", (q) => q.eq("orgId", org._id).eq("slug", args.eventSlug))
      .unique();
    if (!event || event.status !== "published") throw new ConvexError("Event not found");
    if (!event.registrationOpen) throw new ConvexError("Registration is closed for this event");
    if (event.ticketPriceCents > 0) throw new ConvexError("Paid registration is not supported yet");

    const name = args.attendeeName.trim();
    const email = args.attendeeEmail.trim().toLowerCase();
    if (!name) throw new ConvexError("Name is required");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      throw new ConvexError("A valid email is required");

    const fields = (
      await ctx.db
        .query("participantFields")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .collect()
    ).filter((f) => f.archivedAt === undefined);

    const fieldValues: Record<
      string,
      {
        labelSnapshot: string;
        typeSnapshot: (typeof fields)[number]["type"];
        value: string | boolean | null;
      }
    > = {};
    for (const field of fields) {
      const raw = args.answers[field._id];
      const empty =
        raw === undefined ||
        raw === null ||
        (typeof raw === "string" && raw.trim() === "") ||
        (field.type === "checkbox" && raw === false);
      if (field.required && empty) throw new ConvexError(`${field.label} is required`);
      fieldValues[field._id] = {
        labelSnapshot: field.label,
        typeSnapshot: field.type,
        value: raw === undefined ? null : raw,
      };
    }

    const registrationId = await ctx.db.insert("registrations", {
      eventId: event._id,
      attendeeName: name,
      attendeeEmail: email,
      status: "registered",
      fieldValues,
      updatedAt: Date.now(),
    });
    const accessToken = randomToken();
    await ctx.db.insert("tickets", {
      registrationId,
      eventId: event._id,
      accessToken,
      checkInToken: randomToken(),
      updatedAt: Date.now(),
    });

    await ctx.db.patch(event._id, {
      registeredCount: event.registeredCount + 1,
      updatedAt: Date.now(),
    });

    await ctx.scheduler.runAfter(0, internal.emails.sendConfirmation, {
      accessToken,
    });
    return { accessToken };
  },
});

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event) return [];
    await requireMembership(ctx, event.orgId);
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(LIST_LIMIT);
    return Promise.all(
      registrations.map(async (reg) => {
        const ticket = await ctx.db
          .query("tickets")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .unique();
        return { ...reg, ticket };
      }),
    );
  },
});

export const getForOrganiser = query({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const reg = await ctx.db.get(registrationId);
    if (!reg) return null;
    await requireMembership(ctx, (await ctx.db.get(reg.eventId))!.orgId);
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .unique();
    return { ...reg, ticket };
  },
});

export const cancel = mutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const { reg, event } = await requireOrganiserForRegistration(ctx, registrationId);
    if (reg.status === "cancelled") return;
    await ctx.db.patch(reg._id, {
      status: "cancelled",
      updatedAt: Date.now(),
    });
    await ctx.db.patch(event._id, {
      registeredCount: Math.max(0, event.registeredCount - 1),
      cancelledCount: event.cancelledCount + 1,
      updatedAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const { reg, event } = await requireOrganiserForRegistration(ctx, registrationId);
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .unique();
    if (ticket) await ctx.db.delete(ticket._id);
    await ctx.db.delete(reg._id);
    await ctx.db.patch(event._id, {
      registeredCount:
        reg.status === "registered"
          ? Math.max(0, event.registeredCount - 1)
          : event.registeredCount,
      cancelledCount:
        reg.status === "cancelled" ? Math.max(0, event.cancelledCount - 1) : event.cancelledCount,
      checkedInCount: ticket?.checkedInAt
        ? Math.max(0, event.checkedInCount - 1)
        : event.checkedInCount,
      updatedAt: Date.now(),
    });
  },
});

async function requireOrganiserForRegistration(
  ctx: MutationCtx,
  registrationId: Id<"registrations">,
) {
  const reg = await ctx.db.get(registrationId);
  if (!reg) throw new ConvexError("Registration not found");
  const event = await ctx.db.get(reg.eventId);
  if (!event) throw new ConvexError("Event not found");
  await requireMembership(ctx, event.orgId);
  return { reg, event };
}
