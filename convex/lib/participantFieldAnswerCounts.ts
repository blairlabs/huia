import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { answerHasValue } from "@/shared/participant-answers";
import type { FieldValues } from "@/convex/lib/registrations";

export async function applyFieldAnswerCountDeltas(
  ctx: MutationCtx,
  deltas: Map<Id<"participantFields">, number>,
) {
  await Promise.all(
    [...deltas].map(async ([fieldId, delta]) => {
      if (delta === 0) return;
      const field = await ctx.db.get("participantFields", fieldId);

      if (!field) return;
      await ctx.db.patch("participantFields", fieldId, {
        answerCount: Math.max(0, field.answerCount + delta),
        updatedAt: Date.now(),
      });
    }),
  );
}

export function answerCountDeltasFromValues(
  ctx: MutationCtx,
  fieldValues: FieldValues,
  sign: 1 | -1,
): Map<Id<"participantFields">, number> {
  const deltas = new Map<Id<"participantFields">, number>();

  for (const [rawFieldId, answer] of Object.entries(fieldValues)) {
    if (!answerHasValue(answer.value)) continue;
    const fieldId = ctx.db.normalizeId("participantFields", rawFieldId);

    if (fieldId) deltas.set(fieldId, sign);
  }

  return deltas;
}

export async function incrementFieldAnswerCountsFromValues(
  ctx: MutationCtx,
  fieldValues: FieldValues,
) {
  await applyFieldAnswerCountDeltas(ctx, answerCountDeltasFromValues(ctx, fieldValues, 1));
}

export async function decrementFieldAnswerCountsFromValues(
  ctx: MutationCtx,
  fieldValues: FieldValues,
) {
  await applyFieldAnswerCountDeltas(ctx, answerCountDeltasFromValues(ctx, fieldValues, -1));
}

// fallow-ignore-next-line complexity -- the loop computes one delta per Participant Field touched by the update.
export function answerCountDeltasOnUpdate(
  ctx: MutationCtx,
  before: FieldValues,
  after: FieldValues,
): Map<Id<"participantFields">, number> {
  const deltas = new Map<Id<"participantFields">, number>();

  for (const rawFieldId of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const delta =
      Number(answerHasValue(after[rawFieldId]?.value)) -
      Number(answerHasValue(before[rawFieldId]?.value));

    if (delta === 0) continue;
    const fieldId = ctx.db.normalizeId("participantFields", rawFieldId);

    if (fieldId) deltas.set(fieldId, delta);
  }

  return deltas;
}

export async function syncFieldAnswerCountsOnUpdate(
  ctx: MutationCtx,
  before: FieldValues,
  after: FieldValues,
) {
  await applyFieldAnswerCountDeltas(ctx, answerCountDeltasOnUpdate(ctx, before, after));
}
