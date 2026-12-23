import { ConvexError, v } from "convex/values";
import { Match, Result } from "effect";
import { paginationOptsValidator } from "convex/server";
import { internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import { commitTransition } from "@/convex/lib/commitTransition";
import type { CommittedTransition, TransitionRejectedError } from "@/convex/lib/commitTransition";
import {
  getEventWithMembership,
  requireEventEditable,
  requireEventWithMembership,
} from "@/convex/lib/events";
import { memberMutation, memberQuery, zMemberMutation } from "@/convex/lib/functions";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";
import { MAX_PARTICIPANT_FIELDS, MAX_PARTICIPANT_FIELDS_TOTAL } from "@/shared/limits";
import {
  optionsRevisionMismatchMessage,
  SELECT_OPTIONS_REQUIRED_MESSAGE,
  optionLabelKey,
  participantFieldOptionsError,
  createParticipantFieldArgs,
  selectOptionsMissing,
  updateParticipantFieldArgs,
} from "@/shared/participant-fields";
import { validationError } from "@/convex/lib/zodMutations";
import { answerHasValue, isSelectAnswer, selectAnswerLabel } from "@/shared/participant-answers";
import { fieldValuesSearchText } from "@/convex/lib/registrations";
import { personIndexFields } from "@/convex/lib/tablePages";
import { listParticipantFields } from "@/convex/lib/participantFields";
import { slugify } from "@/convex/lib/slug";
import { reorderMismatchMessage } from "@/convex/lib/reorder";
import {
  ACTIVE_FIELD_LIMIT_MESSAGE,
  deriveParticipantFieldState,
  isActiveParticipantField,
  transitionParticipantField,
} from "@/shared/participant-field-state";
import type {
  ParticipantFieldEvent,
  ParticipantFieldState,
} from "@/shared/participant-field-state";
import { isReservedVariableKey } from "@/shared/template-variables";
import { shouldNeverHappen } from "@/shared/defects";

async function requireEventFields(
  ctx: QueryCtx & Pick<MemberContext, "org" | "can">,
  eventId: Id<"events">,
): Promise<{ event: Doc<"events">; fields: Doc<"participantFields">[] } | null> {
  const event = await getEventWithMembership(ctx, eventId);

  if (!event) return null;
  const fields = await listParticipantFields(ctx, eventId);

  return { event, fields };
}

function fieldHasStoredAnswers(field: Doc<"participantFields">): boolean {
  return field.answerCount > 0;
}

const PENDING_CHECKOUT_SCAN_LIMIT = 100;

/** Builds a predicate reporting whether a Participant Field must keep its type locked because it has stored answers, pending Checkout answers, or a saturated pending-checkout scan. */
export async function fieldAnswerLock(ctx: QueryCtx, eventId: Id<"events">) {
  const pending = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "pending"))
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

function activeFieldCount(fields: Doc<"participantFields">[]): number {
  return fields.filter(isActiveParticipantField).length;
}

function assertActiveFieldCapacity(fields: Doc<"participantFields">[]): void {
  if (activeFieldCount(fields) >= MAX_PARTICIPANT_FIELDS) {
    throw new ConvexError(ACTIVE_FIELD_LIMIT_MESSAGE);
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

/** Lists all Participant Fields for an Event annotated with `hasAnswers`, or returns an empty array if the Event is inaccessible. */
export const listForEvent = memberQuery({
  permission: "participants:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const result = await requireEventFields(ctx, eventId);

    if (!result) return [];

    const hasAnswers = await fieldAnswerLock(ctx, eventId);

    return result.fields.map((field) => Object.assign(field, { hasAnswers: hasAnswers(field) }));
  },
});

const PAGE_OFFSET_CURSOR = /^\d+$/;

/** Returns an offset-paginated page of Participant Fields for an Event, optionally excluding archived fields and annotating each with `hasAnswers`. */
export const listPage = memberQuery({
  permission: "participants:read",
  args: {
    eventId: v.id("events"),
    includeArchived: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    limit: v.number(),
  },
  handler: async (ctx, { eventId, includeArchived = true, cursor, limit }) => {
    await requireEventWithMembership(ctx, eventId);

    if (!Number.isSafeInteger(limit) || limit < 1 || limit > TABLE_PAGE_SIZE) {
      throw new ConvexError(`Cannot load more than ${TABLE_PAGE_SIZE} rows at once`);
    }

    const offset = cursor && PAGE_OFFSET_CURSOR.test(cursor) ? Number(cursor) : 0;
    const allFields = await listParticipantFields(ctx, eventId);

    const visible = includeArchived
      ? allFields
      : allFields.filter((field) => isActiveParticipantField(field));

    const slice = visible.slice(offset, offset + limit);
    const hasAnswers = await fieldAnswerLock(ctx, eventId);
    const nextOffset = offset + slice.length;
    const isDone = nextOffset >= visible.length;

    return {
      page: slice.map((field) => Object.assign(field, { hasAnswers: hasAnswers(field) })),
      isDone,
      continueCursor: isDone ? "" : String(nextOffset),
    };
  },
});

/** Lists Participant Fields to display as Participant table columns: active fields plus archived fields that have stored Registration answers. */
export const listForParticipantTable = memberQuery({
  permission: "participants:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const result = await requireEventFields(ctx, eventId);

    if (!result) return [];

    return result.fields
      .map((field) => Object.assign(field, { hasAnswers: fieldHasStoredAnswers(field) }))
      .filter((field) => isActiveParticipantField(field) || field.hasAnswers);
  },
});

/** Creates a new Participant Field on an editable Event with a unique template variable key, enforcing active and total field limits. */
export const create = zMemberMutation({
  permission: "participants:manage",
  audit: { action: "Created participant field", table: "participantFields" },
  args: createParticipantFieldArgs,
  handler: async (ctx, { eventId, label, type, required, options, filledBy }) => {
    await requireEventEditable(ctx, eventId);
    const existing = await listParticipantFields(ctx, eventId);

    assertFieldCapacity(existing);

    const order = existing.length;
    const key = uniqueFieldKey(label, existing, `field-${order + 1}`);

    return await ctx.db.insert("participantFields", {
      eventId,
      key,
      label,
      type,
      required,
      filledBy,
      options,
      order,
      answerCount: 0,
      optionAnswerCounts: {},
      optionsRevision: 0,
      updatedAt: Date.now(),
    });
  },
});

/** Updates a Participant Field on an editable Event, locking type changes once answers exist, merging select options with optimistic revision checks, and scheduling answer relabelling when option labels change. */
export const update = zMemberMutation({
  permission: "participants:manage",
  audit: { action: "Edited participant field", table: "participantFields" },
  args: updateParticipantFieldArgs,
  handler: async (ctx, { fieldId, ...rest }) => {
    const field = await ctx.db.get("participantFields", fieldId);

    if (!field) throw new ConvexError("Field not found");
    await requireEventEditable(ctx, field.eventId);

    const nextType = rest.type ?? field.type;
    const hasAnswers = await fieldAnswerLock(ctx, field.eventId);

    if (rest.type !== undefined && rest.type !== field.type && hasAnswers(field)) {
      throw new ConvexError("Cannot change field type after answers exist");
    }

    const { options, optionsRevision, ...fields } = rest;
    const patch: Partial<Doc<"participantFields">> = { ...fields, updatedAt: Date.now() };

    if (options) {
      if (optionsRevision !== field.optionsRevision) {
        throw new ConvexError(
          optionsRevisionMismatchMessage(optionsRevision, field.optionsRevision),
        );
      }

      const next = mergeOptions(field, options);

      const optionsError = participantFieldOptionsError(next, {
        requireActive: nextType === "select",
      });

      if (optionsError) throw validationError(["options"], optionsError);

      patch.options = next;
      patch.optionsRevision = field.optionsRevision + 1;
    } else if (selectOptionsMissing(nextType, field.options)) {
      throw validationError(["options"], SELECT_OPTIONS_REQUIRED_MESSAGE);
    }

    await ctx.db.patch("participantFields", fieldId, patch);

    if (
      patch.options &&
      field.answerCount > 0 &&
      changedOptionIds(field.options, patch.options).length > 0
    ) {
      await ctx.scheduler.runAfter(0, internal.participantFields.relabelAnswers, {
        fieldId,
        paginationOpts: { numItems: RELABEL_BATCH, cursor: null },
      });
    }
  },
});

function takeOptionByLabel(pool: NonNullable<Doc<"participantFields">["options"]>, label: string) {
  const index = pool.findIndex(
    (candidate) => optionLabelKey(candidate.label) === optionLabelKey(label),
  );

  if (index === -1) return null;

  return pool.splice(index, 1)[0] ?? null;
}

function mergeOptions(
  field: Doc<"participantFields">,
  options: Doc<"participantFields">["options"] = [],
) {
  const current = field.options ?? [];
  const counts = field.optionAnswerCounts;
  const active = current.filter((option) => option.removedAt === undefined);
  const tombstones = current.filter((option) => option.removedAt !== undefined);
  const incomingIds = new Set(options.map((option) => option.id));
  const reusableTombstones = tombstones.filter((option) => (counts[option.id] ?? 0) > 0);

  const removedActive = active.filter(
    (option) => !incomingIds.has(option.id) && (counts[option.id] ?? 0) > 0,
  );

  const kept: NonNullable<Doc<"participantFields">["options"]> = [];

  for (const option of options) {
    if (active.some((candidate) => candidate.id === option.id)) {
      kept.push({ id: option.id, label: option.label });

      continue;
    }

    if (tombstones.some((tombstone) => tombstone.id === option.id)) continue;

    const restored =
      takeOptionByLabel(removedActive, option.label) ??
      takeOptionByLabel(reusableTombstones, option.label);

    if (restored) {
      kept.push({ id: restored.id, label: option.label });

      continue;
    }

    kept.push({ id: option.id, label: option.label });
  }

  const now = Date.now();

  const answered = removedActive.map((option) => ({
    id: option.id,
    label: option.label,
    removedAt: now,
  }));

  return [...kept, ...reusableTombstones, ...answered];
}

function changedOptionIds(
  before: Doc<"participantFields">["options"],
  after: Doc<"participantFields">["options"],
) {
  const previous = new Map((before ?? []).map((option) => [option.id, option.label]));

  return (after ?? [])
    .filter((option) => previous.has(option.id) && previous.get(option.id) !== option.label)
    .map((option) => option.id);
}

const RELABEL_BATCH = 100;

/**
 * Internal paginated mutation that updates stored select-option labels and search indexes on existing Registrations after a Participant Field option is renamed, scheduling itself for the next page.
 *
 * @throws {Error} When a batch cannot be written; the scheduled run fails visibly in the Convex dashboard and the sweep stops at that page.
 */
export const relabelAnswers = internalMutation({
  args: {
    fieldId: v.id("participantFields"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.null(),
  handler: async (ctx, { fieldId, paginationOpts }) => {
    const field = await ctx.db.get("participantFields", fieldId);

    if (!field) return null;

    const page = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", field.eventId))
      .paginate(paginationOpts);

    await Promise.all(
      page.page.flatMap((registration) => {
        const stored = registration.fieldValues[fieldId];
        const answer = stored?.value;

        if (!stored || !isSelectAnswer(answer)) return [];

        const label = selectAnswerLabel(field.options, answer);

        if (label === answer.label) return [];

        const fieldValues = {
          ...registration.fieldValues,
          [fieldId]: { ...stored, value: { ...answer, label } },
        };

        return [
          ctx.db.patch("registrations", registration._id, {
            fieldValues,
            ...personIndexFields(
              registration.attendeeName,
              registration.attendeeEmail,
              fieldValuesSearchText(fieldValues),
            ),
          }),
        ];
      }),
    );

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.participantFields.relabelAnswers, {
        fieldId,
        paginationOpts: { numItems: RELABEL_BATCH, cursor: page.continueCursor },
      });
    }

    return null;
  },
});

async function applyParticipantFieldEvent(
  ctx: MutationCtx,
  field: Doc<"participantFields">,
  event: ParticipantFieldEvent,
): Promise<
  Result.Result<
    CommittedTransition<
      ParticipantFieldState,
      Pick<Doc<"participantFields">, "archivedAt" | "updatedAt">
    >,
    TransitionRejectedError
  >
> {
  return await commitTransition(
    transitionParticipantField(deriveParticipantFieldState(field), event),
    async (fields) => await ctx.db.patch("participantFields", field._id, fields),
  );
}

async function requireEditableField(
  ctx: MutationCtx & Pick<MemberContext, "org" | "can">,
  fieldId: Id<"participantFields">,
) {
  const field = await ctx.db.get("participantFields", fieldId);

  if (!field) throw new ConvexError("Field not found");
  await requireEventEditable(ctx, field.eventId);

  return field;
}

/** Archives a Participant Field on an editable Event so it is hidden from new Registrations while preserving existing answers. */
export const archive = memberMutation({
  permission: "participants:manage",
  audit: { action: "Archived participant field", table: "participantFields" },
  args: { fieldId: v.id("participantFields") },
  handler: async (ctx, { fieldId }) => {
    const field = await requireEditableField(ctx, fieldId);

    const archived = await applyParticipantFieldEvent(ctx, field, {
      type: "archive-requested",
      now: Date.now(),
    });

    if (Result.isFailure(archived))
      shouldNeverHappen(
        `Archiving a Participant Field is never refused (participant field ${field._id}): ${archived.failure.reason}`,
        archived.failure,
      );
  },
});

/**
 * Restores an archived Participant Field on an editable Event while enforcing the active Participant Field limit.
 *
 * @throws {ConvexError} When the Event already has the most active Participant Fields allowed, so no audit entry is recorded.
 */
export const restore = memberMutation({
  permission: "participants:manage",
  audit: { action: "Restored participant field", table: "participantFields" },
  args: { fieldId: v.id("participantFields") },
  handler: async (ctx, { fieldId }) => {
    const field = await requireEditableField(ctx, fieldId);

    const restored = await applyParticipantFieldEvent(ctx, field, {
      type: "restore-requested",
      now: Date.now(),
      activeFieldCount: activeFieldCount(await listParticipantFields(ctx, field.eventId)),
    });

    if (Result.isFailure(restored)) {
      throw Match.valueTags(restored.failure, {
        TransitionRejectedError: (rejected) => new ConvexError(rejected.reason),
      });
    }
  },
});

/** Reorders active Participant Fields on an editable Event to match `fieldIds`, placing archived fields afterwards. */
export const reorder = memberMutation({
  permission: "participants:manage",
  audit: { action: "Reordered participant fields", table: "participantFields" },
  args: { eventId: v.id("events"), fieldIds: v.array(v.id("participantFields")) },
  handler: async (ctx, { eventId, fieldIds }) => {
    await requireEventEditable(ctx, eventId);
    const fields = await listParticipantFields(ctx, eventId);
    const active = fields.filter(isActiveParticipantField);

    const mismatch = reorderMismatchMessage(
      "fieldIds",
      "active participant field",
      fieldIds,
      active.map((field) => field._id),
    );

    if (mismatch) throw new ConvexError(mismatch);

    const archived = fields.filter((field) => !isActiveParticipantField(field));
    const orderById = new Map(fields.map((field) => [field._id, field.order]));
    const now = Date.now();

    await Promise.all(
      [...fieldIds, ...archived.map((field) => field._id)].flatMap((fieldId, order) =>
        orderById.get(fieldId) === order
          ? []
          : [ctx.db.patch("participantFields", fieldId, { order, updatedAt: now })],
      ),
    );
  },
});
