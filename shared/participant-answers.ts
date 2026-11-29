import { z, type RefinementCtx } from "zod";
import type { Doc } from "@/convex/_generated/dataModel";
import { PARTICIPANT_ANSWER_MAX_CHARS, PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS } from "@/shared/limits";
import {
  activeParticipantFieldOptions,
  optionLabelKey,
  type ParticipantFieldOption,
  type ParticipantFieldType,
} from "@/shared/participant-fields";
import {
  isPhoneAnswer,
  isPhoneAnswerInput,
  phoneAnswerError,
  phoneAnswerText,
  storedPhoneAnswer,
} from "@/shared/phone";

export const phoneAnswerInputSchema = z.object({ country: z.string().min(1), text: z.string() });

export const phoneAnswerSchema = z.object({ country: z.string().min(1), e164: z.string() });

export const selectAnswerSchema = z.object({ optionId: z.string().min(1), label: z.string() });

export type SelectAnswer = z.infer<typeof selectAnswerSchema>;

export const participantAnswerInputSchema = z.union([
  z.string(),
  z.boolean(),
  z.null(),
  phoneAnswerInputSchema,
  selectAnswerSchema,
]);

export const participantAnswerValueSchema = z.union([
  z.string(),
  z.boolean(),
  z.null(),
  phoneAnswerSchema,
  selectAnswerSchema,
]);

export type ParticipantAnswerInput = z.infer<typeof participantAnswerInputSchema>;

export type ParticipantAnswerValue = z.infer<typeof participantAnswerValueSchema>;

export type AnyParticipantAnswer = ParticipantAnswerInput | ParticipantAnswerValue | undefined;

export function isSelectAnswer(value: AnyParticipantAnswer): value is SelectAnswer {
  return (
    typeof value === "object" &&
    value !== null &&
    "optionId" in value &&
    "label" in value &&
    typeof value.optionId === "string" &&
    typeof value.label === "string"
  );
}

export function selectAnswerLabel(
  options: ParticipantFieldOption[] | undefined,
  value: SelectAnswer,
): string {
  return options?.find((option) => option.id === value.optionId)?.label ?? value.label;
}

export const participantAnswersSchema = z.record(z.string(), participantAnswerInputSchema);

export type AnswerFieldForValidation = Pick<
  Doc<"participantFields">,
  "_id" | "label" | "type" | "required" | "options"
>;

export function answerHasValue(value: AnyParticipantAnswer): boolean {
  if (value === undefined || value === null || value === false) return false;

  if (value === true) return true;

  if (isPhoneAnswer(value) || isPhoneAnswerInput(value)) return phoneAnswerText(value) !== "";

  if (isSelectAnswer(value)) return value.optionId !== "" || value.label.trim() !== "";

  return value.trim() !== "";
}

export function isAnswerEmpty(raw: AnyParticipantAnswer, fieldType: ParticipantFieldType): boolean {
  if (raw === undefined || raw === null) return true;

  if (raw === false) return fieldType === "checkbox";

  if (raw === true) return false;

  if (isPhoneAnswer(raw) || isPhoneAnswerInput(raw)) return phoneAnswerText(raw) === "";

  if (isSelectAnswer(raw)) return raw.optionId === "";

  return raw.trim() === "";
}

function matchesKeptOption(
  raw: SelectAnswer,
  keptOption: SelectAnswer,
  keptLabel: string,
): boolean {
  if (raw.optionId !== "") return raw.optionId === keptOption.optionId;

  return raw.label !== "" && optionLabelKey(raw.label) === optionLabelKey(keptLabel);
}

function answerTypeError(
  field: AnswerFieldForValidation,
  raw: AnyParticipantAnswer,
  { archived, keptOption }: { archived: boolean; keptOption: SelectAnswer | null },
): string | null {
  if (raw === undefined || raw === null) return null;

  const isYesNo = raw === true || raw === false;

  if (field.type === "checkbox") return isYesNo ? null : `${field.label} must be a yes/no value`;

  if (field.type === "phone") {
    if (!isPhoneAnswer(raw) && !isPhoneAnswerInput(raw))
      return `${field.label} must be a phone number`;

    return phoneAnswerError(field.label, raw);
  }

  if (field.type === "select") {
    if (!isSelectAnswer(raw)) return `${field.label} must be one of its options`;

    if (raw.label.length > PARTICIPANT_ANSWER_MAX_CHARS) {
      return `${field.label} must be ${PARTICIPANT_ANSWER_MAX_CHARS} characters or fewer`;
    }

    if (archived) return null;

    if (activeParticipantFieldOptions(field.options).some((option) => option.id === raw.optionId))
      return null;

    if (
      keptOption &&
      matchesKeptOption(raw, keptOption, selectAnswerLabel(field.options, keptOption))
    )
      return null;

    return `"${raw.label}" is not one of the ${field.label} options`;
  }

  if (isYesNo || isPhoneAnswer(raw) || isPhoneAnswerInput(raw) || isSelectAnswer(raw))
    return `${field.label} must be text`;

  if (raw.length > PARTICIPANT_ANSWER_MAX_CHARS) {
    return `${field.label} must be ${PARTICIPANT_ANSWER_MAX_CHARS} characters or fewer`;
  }

  return null;
}

export function participantAnswerError(
  field: AnswerFieldForValidation,
  raw: AnyParticipantAnswer,
  {
    archived = false,
    keptOption = null,
  }: { archived?: boolean; keptOption?: SelectAnswer | null } = {},
): string | null {
  const typeError = answerTypeError(field, raw, { archived, keptOption });

  if (typeError) return typeError;

  return !archived && field.required && isAnswerEmpty(raw, field.type)
    ? `${field.label} is required`
    : null;
}

export const PARTICIPANT_ANSWERS_TOTAL_MESSAGE = `Answers must be ${PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS} characters or fewer in total`;

export function storedAnswerValue(raw: AnyParticipantAnswer): ParticipantAnswerValue {
  if (raw === undefined || raw === null || raw === true || raw === false) return raw ?? null;

  if (isPhoneAnswer(raw) || isSelectAnswer(raw)) return raw;

  if (isPhoneAnswerInput(raw)) return storedPhoneAnswer(raw);

  return raw.trim() === "" ? null : raw;
}

function answerTextLength(raw: AnyParticipantAnswer): number {
  const stored = storedAnswerValue(raw);

  if (stored === null || stored === true || stored === false) return 0;

  if (isPhoneAnswer(stored)) return phoneAnswerText(stored).length;

  if (isSelectAnswer(stored)) return stored.label.length;

  return stored.length;
}

export function keptSelectAnswer(value: AnyParticipantAnswer): SelectAnswer | null {
  return isSelectAnswer(value) && (value.optionId !== "" || value.label !== "") ? value : null;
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
  { keptAnswers = {} }: { keptAnswers?: Record<string, AnyParticipantAnswer> } = {},
) {
  for (const field of fields) {
    const message = participantAnswerError(field, answers[field._id], {
      keptOption: keptSelectAnswer(keptAnswers[field._id]),
    });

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
