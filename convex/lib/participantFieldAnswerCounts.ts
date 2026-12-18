import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { answerHasValue, isSelectAnswer } from "@/shared/participant-answers";
import type { FieldValues } from "@/convex/lib/registrations";

/** Signed change to a Participant Field's answered count and per-option selection counts. */
export type FieldAnswerDelta = { count: number; options: Map<string, number> };

function emptyDelta(): FieldAnswerDelta {
  return { count: 0, options: new Map() };
}

/** Accumulate all `FieldAnswerDelta` entries from `source` into `target` in place. */
export function mergeFieldAnswerDeltas(
  target: Map<Id<"participantFields">, FieldAnswerDelta>,
  source: Map<Id<"participantFields">, FieldAnswerDelta>,
) {
  for (const [fieldId, delta] of source) {
    const current = target.get(fieldId) ?? emptyDelta();

    current.count += delta.count;

    for (const [optionId, amount] of delta.options) {
      current.options.set(optionId, (current.options.get(optionId) ?? 0) + amount);
    }

    target.set(fieldId, current);
  }
}

/** Apply non-zero `FieldAnswerDelta` updates to existing `participantFields` records, clamping counts at zero and deleting zeroed option keys. */
export async function applyFieldAnswerCountDeltas(
  ctx: MutationCtx,
  deltas: Map<Id<"participantFields">, FieldAnswerDelta>,
) {
  await Promise.all(
    [...deltas].map(async ([fieldId, delta]) => {
      const optionChanges = [...delta.options].filter(([, amount]) => amount !== 0);

      if (delta.count === 0 && optionChanges.length === 0) return;
      const field = await ctx.db.get("participantFields", fieldId);

      if (!field) return;

      const optionAnswerCounts = { ...field.optionAnswerCounts };

      for (const [optionId, amount] of optionChanges) {
        const count = Math.max(0, (optionAnswerCounts[optionId] ?? 0) + amount);

        if (count === 0) delete optionAnswerCounts[optionId];
        else optionAnswerCounts[optionId] = count;
      }

      await ctx.db.patch("participantFields", fieldId, {
        answerCount: Math.max(0, field.answerCount + delta.count),
        optionAnswerCounts,
        updatedAt: Date.now(),
      });
    }),
  );
}

function addAnswerDelta(
  ctx: MutationCtx,
  deltas: Map<Id<"participantFields">, FieldAnswerDelta>,
  rawFieldId: string,
  value: FieldValues[string]["value"],
  sign: 1 | -1,
) {
  const fieldId = ctx.db.normalizeId("participantFields", rawFieldId);

  if (!fieldId) return;

  const delta = deltas.get(fieldId) ?? emptyDelta();

  if (answerHasValue(value)) delta.count += sign;

  if (isSelectAnswer(value) && value.optionId !== "") {
    delta.options.set(value.optionId, (delta.options.get(value.optionId) ?? 0) + sign);
  }

  deltas.set(fieldId, delta);
}

/** Build per-field `FieldAnswerDelta` entries from a `FieldValues` map using `sign` (`1` to increment, `-1` to decrement), ignoring unknown field IDs. */
export function answerCountDeltasFromValues(
  ctx: MutationCtx,
  fieldValues: FieldValues,
  sign: 1 | -1,
): Map<Id<"participantFields">, FieldAnswerDelta> {
  const deltas = new Map<Id<"participantFields">, FieldAnswerDelta>();

  for (const [rawFieldId, answer] of Object.entries(fieldValues)) {
    addAnswerDelta(ctx, deltas, rawFieldId, answer.value, sign);
  }

  return deltas;
}

/** Increment `participantFields` answer and option counts for all present values in `fieldValues`. */
export async function incrementFieldAnswerCountsFromValues(
  ctx: MutationCtx,
  fieldValues: FieldValues,
) {
  await applyFieldAnswerCountDeltas(ctx, answerCountDeltasFromValues(ctx, fieldValues, 1));
}

/** Decrement `participantFields` answer and option counts for all present values in `fieldValues`. */
export async function decrementFieldAnswerCountsFromValues(
  ctx: MutationCtx,
  fieldValues: FieldValues,
) {
  await applyFieldAnswerCountDeltas(ctx, answerCountDeltasFromValues(ctx, fieldValues, -1));
}

/** Reconcile `participantFields` answer and option counts for the diff between `before` and `after` `FieldValues`. */
export async function syncFieldAnswerCountsOnUpdate(
  ctx: MutationCtx,
  before: FieldValues,
  after: FieldValues,
) {
  const deltas = new Map<Id<"participantFields">, FieldAnswerDelta>();

  for (const rawFieldId of new Set([...Object.keys(before), ...Object.keys(after)])) {
    addAnswerDelta(ctx, deltas, rawFieldId, before[rawFieldId]?.value, -1);
    addAnswerDelta(ctx, deltas, rawFieldId, after[rawFieldId]?.value, 1);
  }

  await applyFieldAnswerCountDeltas(ctx, deltas);
}
