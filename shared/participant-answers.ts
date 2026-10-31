import { z, type RefinementCtx } from "zod";
import type { ParticipantFieldType } from "./participant-fields";

export const participantAnswerValueSchema = z.union([z.string(), z.boolean(), z.null()]);

export type ParticipantAnswerValue = z.infer<typeof participantAnswerValueSchema>;

export const participantAnswersSchema = z.record(z.string(), participantAnswerValueSchema);

export type AnswerFieldForValidation = {
  _id: string;
  label: string;
  type: ParticipantFieldType;
  required: boolean;
  options?: string[];
};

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

function answerTypeSchema(
  field: AnswerFieldForValidation,
  archived: boolean,
): z.ZodType<string | boolean> {
  if (field.type === "checkbox") {
    return z.boolean({ error: `${field.label} must be a yes/no value` });
  }

  const text = z.string({ error: `${field.label} must be text` });

  if (field.type !== "select" || archived) return text;

  return text.refine(
    (answer) => answer.trim() === "" || (field.options ?? []).includes(answer),
    `Select a valid ${field.label}`,
  );
}

export function participantAnswerSchema(
  field: AnswerFieldForValidation,
  { archived = false }: { archived?: boolean } = {},
) {
  const answer = answerTypeSchema(field, archived).nullable().optional();

  if (archived || !field.required) return answer;

  return answer.refine((raw) => !isAnswerEmpty(raw, field.type), `${field.label} is required`);
}

export function participantAnswerError(
  field: AnswerFieldForValidation,
  raw: ParticipantAnswerValue | undefined,
  options?: { archived?: boolean },
): string | null {
  const result = participantAnswerSchema(field, options).safeParse(raw);

  return result.success ? null : (result.error.issues[0]?.message ?? `${field.label} is invalid`);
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
}
