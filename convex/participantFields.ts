import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { fieldFilledBy, fieldType } from "./schema";
import { getEventWithMembership, requireEventEditable } from "@/convex/lib/events";
import {
  MAX_PARTICIPANT_FIELDS,
  MAX_PARTICIPANT_FIELDS_TOTAL,
  MAX_PARTICIPANT_FIELD_OPTIONS,
  PARTICIPANT_FIELD_LABEL_MAX_CHARS,
  PARTICIPANT_FIELD_OPTION_MAX_CHARS,
} from "@/shared/limits";
import { listParticipantFields } from "@/convex/lib/participantFields";
import { slugify } from "@/convex/lib/slug";
import { isReservedVariableKey } from "@/shared/template-variables";

async function requireEventFields(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<{ event: Doc<"events">; fields: Doc<"participantFields">[] } | null> {
  const event = await getEventWithMembership(ctx, eventId);

  if (!event) return null;
  const fields = await listParticipantFields(ctx, eventId);

  return { event, fields };
}

function sortFields(fields: Doc<"participantFields">[]) {
  return fields.toSorted((a, b) => a.order - b.order);
}

function fieldHasStoredAnswers(field: Doc<"participantFields">): boolean {
  return field.answerCount > 0;
}

function assertActiveFieldCapacity(fields: Doc<"participantFields">[]): void {
  const activeCount = fields.filter((field) => field.archivedAt === undefined).length;

  if (activeCount >= MAX_PARTICIPANT_FIELDS) {
    throw new ConvexError(
      `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields. Archive one first.`,
    );
  }
}

function assertFieldCapacity(fields: Doc<"participantFields">[]): void {
  assertActiveFieldCapacity(fields);

  if (fields.length >= MAX_PARTICIPANT_FIELDS_TOTAL) {
    throw new ConvexError(
      `An event can have at most ${MAX_PARTICIPANT_FIELDS_TOTAL} participant fields, including archived ones.`,
    );
  }
}

function assertFieldLabel(label: string): void {
  if (label.length > PARTICIPANT_FIELD_LABEL_MAX_CHARS) {
    throw new ConvexError(
      `Participant field labels can be at most ${PARTICIPANT_FIELD_LABEL_MAX_CHARS} characters.`,
    );
  }
}

function assertFieldOptions(options: string[] | undefined): void {
  if (options === undefined) return;

  if (options.length > MAX_PARTICIPANT_FIELD_OPTIONS) {
    throw new ConvexError(
      `A participant field can have at most ${MAX_PARTICIPANT_FIELD_OPTIONS} options.`,
    );
  }

  if (options.some((option) => option.length > PARTICIPANT_FIELD_OPTION_MAX_CHARS)) {
    throw new ConvexError(
      `Participant field options can be at most ${PARTICIPANT_FIELD_OPTION_MAX_CHARS} characters.`,
    );
  }
}

function uniqueFieldKey(label: string, existing: Doc<"participantFields">[], fallback: string) {
  const slug = slugify(label);
  const used = new Set(existing.map((field) => field.key));

  if (slug) {
    if (!used.has(slug) && !isReservedVariableKey(slug)) return slug;

    if (!isReservedVariableKey(slug)) {
      throw new ConvexError(`A field with the variable {{ ${slug} }} already exists`);
    }
  }

  let suffix = 0;

  while (true) {
    const key = suffix === 0 ? fallback : nextFallbackKey(fallback, suffix);

    if (!used.has(key) && !isReservedVariableKey(key)) return key;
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

    return sortFields(result.fields).map((field) =>
      Object.assign(field, { hasAnswers: fieldHasStoredAnswers(field) }),
    );
  },
});

export const listForParticipantTable = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const result = await requireEventFields(ctx, eventId);

    if (!result) return [];

    return sortFields(result.fields)
      .map((field) => Object.assign(field, { hasAnswers: fieldHasStoredAnswers(field) }))
      .filter((field) => field.archivedAt === undefined || field.hasAnswers);
  },
});

export const create = mutation({
  args: {
    eventId: v.id("events"),
    label: v.string(),
    type: fieldType,
    filledBy: fieldFilledBy,
    required: v.boolean(),
    options: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { eventId, label, type, filledBy, required, options }) => {
    await requireEventEditable(ctx, eventId);
    const existing = await listParticipantFields(ctx, eventId);

    assertFieldCapacity(existing);
    assertFieldLabel(label);
    assertFieldOptions(options);

    const order = existing.length;
    const key = uniqueFieldKey(label, existing, `field-${order + 1}`);

    return ctx.db.insert("participantFields", {
      eventId,
      key,
      label,
      type,
      filledBy,
      required: filledBy === "participant" && required,
      options: type === "select" ? options : undefined,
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
    filledBy: v.optional(fieldFilledBy),
    required: v.optional(v.boolean()),
    options: v.optional(v.array(v.string())),
    order: v.optional(v.number()),
  },
  handler: async (ctx, { fieldId, ...rest }) => {
    const field = await ctx.db.get("participantFields", fieldId);

    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);

    if (rest.label !== undefined) assertFieldLabel(rest.label);

    if (rest.options !== undefined) assertFieldOptions(rest.options);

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

    const filledBy = rest.filledBy ?? field.filledBy;

    const patch = {
      ...rest,
      required: filledBy === "participant" && (rest.required ?? field.required),
      updatedAt: Date.now(),
    } satisfies Partial<Doc<"participantFields">>;

    await ctx.db.patch("participantFields", fieldId, patch);
  },
});

export const archive = mutation({
  args: { fieldId: v.id("participantFields") },
  handler: async (ctx, { fieldId }) => {
    const field = await ctx.db.get("participantFields", fieldId);

    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);
    await ctx.db.patch("participantFields", fieldId, {
      archivedAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

export const restore = mutation({
  args: { fieldId: v.id("participantFields") },
  handler: async (ctx, { fieldId }) => {
    const field = await ctx.db.get("participantFields", fieldId);

    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);

    if (field.archivedAt !== undefined) {
      assertActiveFieldCapacity(await listParticipantFields(ctx, field.eventId));
    }

    await ctx.db.patch("participantFields", fieldId, {
      archivedAt: undefined,
      updatedAt: Date.now(),
    });
  },
});
