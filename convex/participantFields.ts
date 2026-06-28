import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { fieldType } from "./schema";
import { getEventWithMembership, requireEventEditable } from "@/convex/lib/events";
import { LIST_LIMIT } from "@/convex/lib/limits";
import { slugify } from "@/convex/lib/slug";

async function requireEventFields(
  ctx: QueryCtx,
  eventId: Id<"events">,
  limit?: number,
): Promise<{ event: Doc<"events">; fields: Doc<"participantFields">[] } | null> {
  const event = await getEventWithMembership(ctx, eventId);
  if (!event) return null;
  const fieldsQuery = ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId));
  const fields = limit === undefined ? await fieldsQuery.collect() : await fieldsQuery.take(limit);
  return { event, fields };
}

function sortFields(fields: Doc<"participantFields">[]) {
  return fields.sort((a, b) => a.order - b.order);
}

function fieldHasStoredAnswers(field: Doc<"participantFields">): boolean {
  return field.answerCount > 0;
}

function uniqueFieldKey(label: string, existing: Doc<"participantFields">[], fallback: string) {
  const slug = slugify(label);
  const used = new Set(existing.map((field) => field.key));
  if (slug) {
    if (!used.has(slug)) return slug;
    throw new ConvexError(`A field with the variable {{ ${slug} }} already exists`);
  }
  let suffix = 0;
  while (true) {
    const key = suffix === 0 ? fallback : nextFallbackKey(fallback, suffix);
    if (!used.has(key)) return key;
    suffix += 1;
  }
}

function nextFallbackKey(fallback: string, increment: number) {
  const match = /^(.*?)-(\d+)$/.exec(fallback);
  if (!match) return `${fallback}-${increment + 1}`;
  return `${match[1]}-${Number(match[2]) + increment}`;
}

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const result = await requireEventFields(ctx, eventId);
    if (!result) return [];
    return sortFields(result.fields).map((field) => ({
      ...field,
      hasAnswers: fieldHasStoredAnswers(field),
    }));
  },
});

export const listForParticipantTable = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const result = await requireEventFields(ctx, eventId, LIST_LIMIT);
    if (!result) return [];

    return sortFields(result.fields)
      .map((field) => ({
        ...field,
        hasAnswers: fieldHasStoredAnswers(field),
      }))
      .filter((field) => field.archivedAt === undefined || field.hasAnswers);
  },
});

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
    const key = uniqueFieldKey(label, existing, `field-${order + 1}`);
    return ctx.db.insert("participantFields", {
      eventId,
      key,
      label,
      type,
      required,
      options,
      order,
      answerCount: 0,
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

    if (rest.type !== undefined && rest.type !== field.type) {
      if (fieldHasStoredAnswers(field)) {
        throw new ConvexError("Cannot change field type after answers exist");
      }
    }
    if (rest.options !== undefined && field.type === "select") {
      if (fieldHasStoredAnswers(field)) {
        throw new ConvexError("Cannot change field options after answers exist");
      }
    }
    const patch: {
      label?: string;
      key?: string;
      type?: Doc<"participantFields">["type"];
      required?: boolean;
      options?: string[];
      order?: number;
      updatedAt: number;
    } = { ...rest, updatedAt: Date.now() };
    if (rest.label !== undefined && rest.label !== field.label) {
      const existing = await ctx.db
        .query("participantFields")
        .withIndex("by_event", (q) => q.eq("eventId", field.eventId))
        .collect();
      patch.key = uniqueFieldKey(
        rest.label,
        existing.filter((other) => other._id !== fieldId),
        field.key,
      );
    }
    await ctx.db.patch(fieldId, patch);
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
