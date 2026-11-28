import { z, type RefinementCtx } from "zod";
import type { Doc } from "@/convex/_generated/dataModel";
import { PARTICIPANT_ANSWER_MAX_CHARS, PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS } from "@/shared/limits";
import type { ParticipantFieldType } from "@/shared/participant-fields";
import {
  isPhoneAnswer,
  isPhoneAnswerInput,
  phoneAnswerError,
  phoneAnswerText,
  storedPhoneAnswer,
} from "@/shared/phone";

export const phoneAnswerInputSchema = z.object({ country: z.string().min(1), text: z.string() });

export const phoneAnswerSchema = z.object({ country: z.string().min(1), e164: z.string() });

export const participantAnswerInputSchema = z.union([
  z.string(),
  z.boolean(),
  z.null(),
  phoneAnswerInputSchema,
]);

export const participantAnswerValueSchema = z.union([
  z.string(),
  z.boolean(),
  z.null(),
  phoneAnswerSchema,
]);

export type ParticipantAnswerInput = z.infer<typeof participantAnswerInputSchema>;

export type ParticipantAnswerValue = z.infer<typeof participantAnswerValueSchema>;

export type AnyParticipantAnswer = ParticipantAnswerInput | ParticipantAnswerValue | undefined;

export const participantAnswersSchema = z.record(z.string(), participantAnswerInputSchema);

export type AnswerFieldForValidation = Pick<
  Doc<"participantFields">,
  "_id" | "label" | "type" | "required" | "options"
>;

export function answerHasValue(value: AnyParticipantAnswer): boolean {
  if (value === undefined || value === null || value === false) return false;

  if (value === true) return true;

  if (isPhoneAnswer(value) || isPhoneAnswerInput(value)) return phoneAnswerText(value) !== "";

  return value.trim() !== "";
}

export function isAnswerEmpty(raw: AnyParticipantAnswer, fieldType: ParticipantFieldType): boolean {
  if (raw === undefined || raw === null) return true;

  if (raw === false) return fieldType === "checkbox";

  if (raw === true) return false;

  if (isPhoneAnswer(raw) || isPhoneAnswerInput(raw)) return phoneAnswerText(raw) === "";

  return raw.trim() === "";
}

function answerTypeError(
  field: AnswerFieldForValidation,
  raw: AnyParticipantAnswer,
  archived: boolean,
): string | null {
  if (raw === undefined || raw === null) return null;

  const isYesNo = raw === true || raw === false;

  if (field.type === "checkbox") return isYesNo ? null : `${field.label} must be a yes/no value`;

  if (field.type === "phone") {
    if (!isPhoneAnswer(raw) && !isPhoneAnswerInput(raw))
      return `${field.label} must be a phone number`;

    return phoneAnswerError(field.label, raw);
  }

  if (isYesNo || isPhoneAnswer(raw) || isPhoneAnswerInput(raw))
    return `${field.label} must be text`;

  if (raw.length > PARTICIPANT_ANSWER_MAX_CHARS) {
    return `${field.label} must be ${PARTICIPANT_ANSWER_MAX_CHARS} characters or fewer`;
  }

  if (field.type !== "select" || archived || raw.trim() === "") return null;

  return (field.options ?? []).includes(raw) ? null : `Select a valid ${field.label}`;
}

export function participantAnswerError(
  field: AnswerFieldForValidation,
  raw: AnyParticipantAnswer,
  { archived = false }: { archived?: boolean } = {},
): string | null {
  const typeError = answerTypeError(field, raw, archived);

  if (typeError) return typeError;

  return !archived && field.required && isAnswerEmpty(raw, field.type)
    ? `${field.label} is required`
    : null;
}

export const PARTICIPANT_ANSWERS_TOTAL_MESSAGE = `Answers must be ${PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS} characters or fewer in total`;

export function storedAnswerValue(raw: AnyParticipantAnswer): ParticipantAnswerValue {
  if (raw === undefined || raw === null || raw === true || raw === false) return raw ?? null;

  if (isPhoneAnswer(raw)) return raw;

  if (isPhoneAnswerInput(raw)) return storedPhoneAnswer(raw);

  return raw.trim() === "" ? null : raw;
}

function answerTextLength(raw: AnyParticipantAnswer): number {
  const stored = storedAnswerValue(raw);

  if (stored === null || stored === true || stored === false) return 0;

  return isPhoneAnswer(stored) ? phoneAnswerText(stored).length : stored.length;
}

export function answersExceedTotal(values: Iterable<AnyParticipantAnswer>): boolean {
  let total = 0;

  for (const raw of values) total += answerTextLength(raw);

  return total > PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS;
}

export function validateParticipantAnswers(
  answers: Record<string, AnyParticipantAnswer>,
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
