import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { getEventWithMembership, requireEventEditable } from "@/convex/lib/events";
import { MAX_PARTICIPANT_FIELDS, MAX_PARTICIPANT_FIELDS_TOTAL } from "@/shared/limits";
import {
  SELECT_OPTIONS_REQUIRED_MESSAGE,
  createParticipantFieldArgs,
  selectOptionsMissing,
  updateParticipantFieldArgs,
} from "@/shared/participant-fields";
import { validationError, zMutation } from "./lib/zodMutations";
import { answerHasValue } from "@/shared/participant-answers";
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

const PENDING_CHECKOUT_SCAN_LIMIT = 100;

async function fieldAnswerLock(ctx: QueryCtx, eventId: Id<"events">) {
  const pending = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_status_and_expiry", (q) =>
      q.eq("eventId", eventId).eq("status", "pending"),
    )
    .take(PENDING_CHECKOUT_SCAN_LIMIT);

  const saturated = pending.length === PENDING_CHECKOUT_SCAN_LIMIT;

  const heldByCheckout = new Set(
    pending.flatMap((checkout) =>
      Object.entries(checkout.fieldValues)
        .filter(([, answer]) => answerHasValue(answer.value))
        .map(([fieldId]) => fieldId),
    ),
  );

  return (field: Doc<"participantFields">) =>
    fieldHasStoredAnswers(field) || saturated || heldByCheckout.has(field._id);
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

    const hasAnswers = await fieldAnswerLock(ctx, eventId);

    return sortFields(result.fields).map((field) =>
      Object.assign(field, { hasAnswers: hasAnswers(field) }),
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

export const create = zMutation({
  args: createParticipantFieldArgs,
  handler: async (ctx, { eventId, label, type, required, options }) => {
    await requireEventEditable(ctx, eventId);
    const existing = await listParticipantFields(ctx, eventId);

    assertFieldCapacity(existing);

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

export const update = zMutation({
  args: updateParticipantFieldArgs,
  handler: async (ctx, { fieldId, ...rest }) => {
    const field = await ctx.db.get("participantFields", fieldId);

    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);

    if (selectOptionsMissing(rest.type ?? field.type, rest.options ?? field.options)) {
      throw validationError(["options"], SELECT_OPTIONS_REQUIRED_MESSAGE);
    }

    const hasAnswers = await fieldAnswerLock(ctx, field.eventId);

    if (rest.type !== undefined && rest.type !== field.type) {
      if (hasAnswers(field)) {
        throw new ConvexError("Cannot change field type after answers exist");
      }
    }

    if (rest.options !== undefined && field.type === "select") {
      if (hasAnswers(field)) {
        throw new ConvexError("Cannot change field options after answers exist");
      }
    }

    const patch = { ...rest, updatedAt: Date.now() } satisfies Partial<Doc<"participantFields">>;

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
