import type { RefinementCtx } from "zod";

export type ParticipantAnswerValue = string | boolean | null;
export type ParticipantFieldType = "text" | "textarea" | "select" | "checkbox";

export type AnswerFieldForValidation = {
  _id: string;
  label: string;
  type: ParticipantFieldType;
  required: boolean;
  options?: string[];
};

export function answerHasValue(value: ParticipantAnswerValue | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return value === true;
}

export function isAnswerEmpty(
  raw: ParticipantAnswerValue | undefined,
  fieldType: ParticipantFieldType,
): boolean {
  return (
    raw === undefined ||
    raw === null ||
    (typeof raw === "string" && raw.trim() === "") ||
    (fieldType === "checkbox" && raw === false)
  );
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

// fallow-ignore-next-line complexity
function addSelectAnswerIssue(
  answer: ParticipantAnswerValue | undefined,
  field: AnswerFieldForValidation,
  ctx: RefinementCtx,
) {
  if (field.type !== "select") return;
  if (typeof answer !== "string" || answer.trim() === "") return;
  if ((field.options ?? []).includes(answer)) return;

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
      addSelectAnswerIssue(answer, field, ctx);
    }
  }
}
