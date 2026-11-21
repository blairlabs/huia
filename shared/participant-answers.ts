import { z, type RefinementCtx } from "zod";
import type { Doc } from "@/convex/_generated/dataModel";
import { PARTICIPANT_ANSWER_MAX_CHARS, PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS } from "@/shared/limits";
import type { ParticipantFieldType } from "@/shared/participant-fields";

export const participantAnswerValueSchema = z.union([z.string(), z.boolean(), z.null()]);

export type ParticipantAnswerValue = z.infer<typeof participantAnswerValueSchema>;

export const participantAnswersSchema = z.record(z.string(), participantAnswerValueSchema);

export type AnswerFieldForValidation = Pick<
  Doc<"participantFields">,
  "_id" | "label" | "type" | "required" | "options"
>;

export function answerHasValue(value: ParticipantAnswerValue | undefined): boolean {
  if (value === undefined || value === null || value === false) return false;

  if (value === true) return true;

  return value.trim() !== "";
}

export function isAnswerEmpty(
  raw: ParticipantAnswerValue | undefined,
  fieldType: ParticipantFieldType,
): boolean {
  if (raw === undefined || raw === null) return true;

  if (raw === false) return fieldType === "checkbox";

  if (raw === true) return false;

  return raw.trim() === "";
}

function answerTypeError(
  field: AnswerFieldForValidation,
  raw: ParticipantAnswerValue | undefined,
  archived: boolean,
): string | null {
  if (raw === undefined || raw === null) return null;

  const isYesNo = raw === true || raw === false;

  if (field.type === "checkbox") return isYesNo ? null : `${field.label} must be a yes/no value`;

  if (isYesNo) return `${field.label} must be text`;

  if (raw.length > PARTICIPANT_ANSWER_MAX_CHARS) {
    return `${field.label} must be ${PARTICIPANT_ANSWER_MAX_CHARS} characters or fewer`;
  }

  if (field.type !== "select" || archived || raw.trim() === "") return null;

  return (field.options ?? []).includes(raw) ? null : `Select a valid ${field.label}`;
}

export function participantAnswerError(
  field: AnswerFieldForValidation,
  raw: ParticipantAnswerValue | undefined,
  { archived = false }: { archived?: boolean } = {},
): string | null {
  const typeError = answerTypeError(field, raw, archived);

  if (typeError) return typeError;

  return !archived && field.required && isAnswerEmpty(raw, field.type)
    ? `${field.label} is required`
    : null;
}

export const PARTICIPANT_ANSWERS_TOTAL_MESSAGE = `Answers must be ${PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS} characters or fewer in total`;

export function storedAnswerValue(raw: ParticipantAnswerValue | undefined): ParticipantAnswerValue {
  if (raw === undefined || raw === true || raw === false) return raw ?? null;

  return raw === null || raw.trim() === "" ? null : raw;
}

function answerTextLength(raw: ParticipantAnswerValue | undefined): number {
  const stored = storedAnswerValue(raw);

  return stored === null || stored === true || stored === false ? 0 : stored.length;
}

export function answersExceedTotal(values: Iterable<ParticipantAnswerValue | undefined>): boolean {
  let total = 0;

  for (const raw of values) total += answerTextLength(raw);

  return total > PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS;
}

export function validateParticipantAnswers(
  answers: Record<string, ParticipantAnswerValue>,
  fields: AnswerFieldForValidation[],
  ctx: RefinementCtx,
) {
  for (const field of fields) {
    const message = participantAnswerError(field, answers[field._id]);

    if (message) ctx.addIssue({ code: "custom", message, path: ["answers", field._id] });
  }

  const values = fields.map((field) => answers[field._id]);
  const lastFilled = fields.findLast((field) => answerTextLength(answers[field._id]) > 0);

  if (lastFilled && answersExceedTotal(values)) {
    ctx.addIssue({
      code: "custom",
      message: PARTICIPANT_ANSWERS_TOTAL_MESSAGE,
      path: ["answers", lastFilled._id],
    });
  }
}
