import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { fieldType } from "./schema";
import { requireMembership } from "./lib/auth";
import { requireEventEditable } from "./lib/events";
import { LIST_LIMIT } from "./lib/limits";
import { answerHasValue } from "./lib/participantAnswers";
import { slugify } from "./lib/slug";

async function requireEventFields(
  ctx: QueryCtx,
  eventId: Id<"events">,
  limit?: number,
): Promise<{ event: Doc<"events">; fields: Doc<"participantFields">[] } | null> {
  const event = await ctx.db.get(eventId);
  if (!event) return null;
  await requireMembership(ctx, event.orgId);
  const fieldsQuery = ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId));
  const fields = limit === undefined ? await fieldsQuery.collect() : await fieldsQuery.take(limit);
  return { event, fields };
}

function sortFields(fields: Doc<"participantFields">[]) {
  return fields.sort((a, b) => a.order - b.order);
}

function collectFieldIdsWithAnswers(
  registrations: Doc<"registrations">[],
): Set<Id<"participantFields">> {
  const fieldsWithAnswers = new Set<Id<"participantFields">>();
  for (const registration of registrations) {
    for (const [fieldId, answer] of Object.entries(registration.fieldValues)) {
      if (answerHasValue(answer.value)) {
        fieldsWithAnswers.add(fieldId as Id<"participantFields">);
      }
    }
  }
  return fieldsWithAnswers;
}

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const result = await requireEventFields(ctx, eventId);
    if (!result) return [];
    const { event, fields } = result;
    return Promise.all(
      sortFields(fields).map(async (field) => ({
        ...field,
        hasAnswers: await hasAnswers(ctx, event._id, field._id),
      })),
    );
  },
});

export const listForParticipantTable = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const result = await requireEventFields(ctx, eventId, LIST_LIMIT);
    if (!result) return [];

    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(LIST_LIMIT);
    const fieldsWithAnswers = collectFieldIdsWithAnswers(registrations);

    return sortFields(result.fields)
      .map((field) => ({
        ...field,
        hasAnswers: fieldsWithAnswers.has(field._id),
      }))
      .filter((field) => field.archivedAt === undefined || field.hasAnswers);
  },
});

async function hasAnswers(
  ctx: QueryCtx,
  eventId: Id<"events">,
  fieldId: Id<"participantFields">,
): Promise<boolean> {
  const registrations = await ctx.db
    .query("registrations")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .collect();
  return registrations.some((registration) => {
    const answer = registration.fieldValues[fieldId];
    return answer !== undefined && answerHasValue(answer.value);
  });
}

export const create = mutation({
  args: {
    eventId: v.id("events"),
    label: v.string(),
    type: fieldType,
    required: v.boolean(),
    options: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { eventId, label, type, required, options }) => {
    await requireEventEditable(ctx, eventId);
    const existing = await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect();
    const order = existing.length;
    return ctx.db.insert("participantFields", {
      eventId,
      key: slugify(label) || `field-${order + 1}`,
      label,
      type,
      required,
      options,
      order,
      updatedAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    fieldId: v.id("participantFields"),
    label: v.optional(v.string()),
    type: v.optional(fieldType),
    required: v.optional(v.boolean()),
    options: v.optional(v.array(v.string())),
    order: v.optional(v.number()),
  },
  handler: async (ctx, { fieldId, ...rest }) => {
    const field = await ctx.db.get(fieldId);
    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);

    if (
      rest.type !== undefined &&
      rest.type !== field.type &&
      (await hasAnswers(ctx, field.eventId, fieldId))
    ) {
      throw new ConvexError("Cannot change field type after answers exist");
    }
    await ctx.db.patch(fieldId, { ...rest, updatedAt: Date.now() });
  },
});

export const archive = mutation({
  args: { fieldId: v.id("participantFields") },
  handler: async (ctx, { fieldId }) => {
    const field = await ctx.db.get(fieldId);
    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);
    await ctx.db.patch(fieldId, {
      archivedAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

export const restore = mutation({
  args: { fieldId: v.id("participantFields") },
  handler: async (ctx, { fieldId }) => {
    const field = await ctx.db.get(fieldId);
    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);
    await ctx.db.patch(fieldId, {
      archivedAt: undefined,
      updatedAt: Date.now(),
    });
  },
});
