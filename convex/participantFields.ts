import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { fieldType } from "./schema";
import { requireMembership } from "./lib/auth";
import { requireEventEditable } from "./lib/events";
import { slugify } from "./lib/slug";

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event) return [];
    await requireMembership(ctx, event.orgId);
    const fields = await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect();
    return Promise.all(
      fields
        .sort((a, b) => a.order - b.order)
        .map(async (field) => ({
          ...field,
          hasAnswers: await hasAnswers(ctx, eventId, field._id),
        })),
    );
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
  return registrations.some((r) => r.fieldValues[fieldId] !== undefined);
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
