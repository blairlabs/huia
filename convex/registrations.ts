import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { requireMembership } from "./lib/auth";
import { getEventWithMembership } from "@/convex/lib/events";
import { setTicketCheckedIn } from "./lib/checkIn";
import { LIST_LIMIT } from "./lib/limits";
import { answerHasValue, isAnswerEmpty } from "./lib/participantAnswers";
import {
  confirmRegistration,
  validateAndBuildFieldValues,
  validateAttendee,
  type FieldValues,
} from "@/convex/lib/registrations";
import {
  decrementFieldAnswerCountsFromValues,
  syncFieldAnswerCountsOnUpdate,
} from "@/convex/lib/participantFieldAnswerCounts";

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
    if (event.ticketPriceCents > 0) {
      throw new ConvexError("This event requires payment; use checkout");
    }

    const { name, email } = validateAttendee(args.attendeeName, args.attendeeEmail);
    const fieldValues = await validateAndBuildFieldValues(ctx, event, args.answers);
    return confirmRegistration(ctx, { event, name, email, fieldValues });
  },
});

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);
    if (!event) return [];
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

export const remove = mutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const { reg, event } = await requireOrganiserForRegistration(ctx, registrationId);
    const wasCheckedIn = await deleteRegistration(ctx, reg);
    await ctx.db.patch(event._id, {
      registeredCount: Math.max(0, event.registeredCount - 1),
      checkedInCount: wasCheckedIn ? Math.max(0, event.checkedInCount - 1) : event.checkedInCount,
      updatedAt: Date.now(),
    });
  },
});

const BULK_MUTATION_LIMIT = 100;

export const removeMany = mutation({
  args: { registrationIds: v.array(v.id("registrations")) },
  handler: async (ctx, { registrationIds }) => {
    if (registrationIds.length === 0) return;
    if (registrationIds.length > BULK_MUTATION_LIMIT) {
      throw new ConvexError(`Cannot delete more than ${BULK_MUTATION_LIMIT} registrations at once`);
    }

    let event: Doc<"events"> | null = null;
    let deletedCount = 0;
    let checkedInDeleted = 0;

    for (const registrationId of registrationIds) {
      const reg = await ctx.db.get(registrationId);
      if (!reg) continue;

      if (!event) {
        const regEvent = await ctx.db.get(reg.eventId);
        if (!regEvent) continue;
        event = regEvent;
        await requireMembership(ctx, event.orgId);
      } else if (reg.eventId !== event._id) {
        throw new ConvexError("Registrations must belong to the same event");
      }

      const wasCheckedIn = await deleteRegistration(ctx, reg);
      deletedCount += 1;
      if (wasCheckedIn) checkedInDeleted += 1;
    }

    if (event && deletedCount > 0) {
      await ctx.db.patch(event._id, {
        registeredCount: Math.max(0, event.registeredCount - deletedCount),
        checkedInCount: Math.max(0, event.checkedInCount - checkedInDeleted),
        updatedAt: Date.now(),
      });
    }
  },
});

export const update = mutation({
  args: {
    registrationId: v.id("registrations"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
    checkedIn: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { reg, event, membership } = await requireOrganiserForRegistration(
      ctx,
      args.registrationId,
    );
    const { name, email } = validateAttendee(args.attendeeName, args.attendeeEmail);

    const fields = await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .collect();
    const fieldValues = { ...reg.fieldValues };
    for (const field of fields) {
      const isArchived = field.archivedAt !== undefined;
      if (isArchived && !answerHasValue(reg.fieldValues[field._id]?.value)) continue;

      const raw = args.answers[field._id];
      if (!isArchived && field.required && isAnswerEmpty(raw, field.type)) {
        throw new ConvexError(`${field.label} is required`);
      }
      if (
        !isArchived &&
        field.type === "select" &&
        typeof raw === "string" &&
        raw.trim() !== "" &&
        !(field.options ?? []).includes(raw)
      ) {
        throw new ConvexError(`Select a valid ${field.label}`);
      }
      fieldValues[field._id] = {
        labelSnapshot: field.label,
        typeSnapshot: field.type,
        value: raw === undefined ? null : raw,
      };
    }

    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .unique();
    if (!ticket) throw new ConvexError("Ticket not found");

    const now = Date.now();
    await ctx.db.patch(reg._id, {
      attendeeName: name,
      attendeeEmail: email,
      fieldValues,
      updatedAt: now,
    });

    await syncFieldAnswerCountsOnUpdate(ctx, reg.fieldValues, fieldValues);

    await setTicketCheckedIn(ctx, ticket, event, args.checkedIn, membership._id);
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
  const membership = await requireMembership(ctx, event.orgId);
  return { reg, event, membership };
}

async function deleteRegistration(
  ctx: MutationCtx,
  reg: { _id: Id<"registrations">; fieldValues: FieldValues },
): Promise<boolean> {
  const ticket = await ctx.db
    .query("tickets")
    .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
    .unique();
  await decrementFieldAnswerCountsFromValues(ctx, reg.fieldValues);
  if (ticket) await ctx.db.delete(ticket._id);
  await ctx.db.delete(reg._id);
  return Boolean(ticket?.checkedInAt);
}
