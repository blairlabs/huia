import type { RefinementCtx } from "zod";
import { isCountryCode } from "./country";

export type ParticipantAnswerValue = string | boolean | null;

export type ParticipantFieldType = "text" | "textarea" | "select" | "checkbox" | "country";

export type ParticipantFieldFilledBy = "participant" | "admin";

export type AnswerFieldForValidation = {
  _id: string;
  label: string;
  type: ParticipantFieldType;
  required: boolean;
  options?: string[];
};

export function isTextAnswer(value: ParticipantAnswerValue | undefined): value is string {
  return typeof value === "string";
}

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

function addRequiredAnswerIssue(
  answer: ParticipantAnswerValue | undefined,
  field: AnswerFieldForValidation,
  ctx: RefinementCtx,
) {
  if (!field.required || !isAnswerEmpty(answer, field.type)) return;
  ctx.addIssue({
    code: "custom",
    message: `${field.label} is required`,
    path: ["answers", field._id],
  });
}

export function isValidChoiceAnswer(
  field: Pick<AnswerFieldForValidation, "type" | "options">,
  answer: string,
): boolean {
  if (answer.trim() === "") return true;

  if (field.type === "select") return (field.options ?? []).includes(answer);

  if (field.type === "country") return isCountryCode(answer);

  return true;
}

function addChoiceAnswerIssue(
  answer: ParticipantAnswerValue | undefined,
  field: AnswerFieldForValidation,
  ctx: RefinementCtx,
) {
  if (!isTextAnswer(answer) || isValidChoiceAnswer(field, answer)) return;

  ctx.addIssue({
    code: "custom",
    message: `Select a valid ${field.label}`,
    path: ["answers", field._id],
  });
}

export function validateParticipantAnswers(
  answers: Record<string, ParticipantAnswerValue>,
  fields: AnswerFieldForValidation[],
  ctx: RefinementCtx,
  options: { validateSelectOptions?: boolean } = {},
) {
  for (const field of fields) {
    const answer = answers[field._id];
    addRequiredAnswerIssue(answer, field, ctx);

    if (options.validateSelectOptions) {
      addChoiceAnswerIssue(answer, field, ctx);
    }
  }
}
