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
  phoneAnswerDisplay,
  phoneAnswerError,
  phoneAnswerInputFromString,
  phoneAnswerText,
  storedPhoneAnswer,
} from "@/shared/phone";

export const phoneAnswerInputSchema = z.object({ country: z.string().min(1), text: z.string() });

export const phoneAnswerSchema = z.object({ country: z.string().min(1), e164: z.string() });

export const selectAnswerSchema = z.object({ optionId: z.string().min(1), label: z.string() });

export type SelectAnswer = z.infer<typeof selectAnswerSchema>;

export const selectLabelInputSchema = z.object({ unmatchedLabel: z.string().min(1) });

export type SelectLabelInput = z.infer<typeof selectLabelInputSchema>;

export const participantAnswerInputSchema = z.union([
  z.string(),
  z.boolean(),
  z.null(),
  phoneAnswerInputSchema,
  selectAnswerSchema,
  selectLabelInputSchema,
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

export function isSelectLabelInput(value: AnyParticipantAnswer): value is SelectLabelInput {
  return (
    typeof value === "object" &&
    value !== null &&
    "unmatchedLabel" in value &&
    typeof value.unmatchedLabel === "string"
  );
}

export function selectAnswerLabel(
  options: ParticipantFieldOption[] | undefined,
  value: SelectAnswer,
): string {
  return options?.find((option) => option.id === value.optionId)?.label ?? value.label;
}

function selectOptionMatches(field: Pick<AnswerFieldForValidation, "options">, raw: string) {
  const text = raw.trim();
  const options = activeParticipantFieldOptions(field.options);

  return {
    text,
    byId: options.find((option) => option.id === text),
    byLabel: options.find((option) => optionLabelKey(option.label) === optionLabelKey(text)),
  };
}

function selectAnswerJson(option: ParticipantFieldOption): string {
  return JSON.stringify({ optionId: option.id, label: option.label });
}

function ambiguousSelectOptionError(
  field: Pick<AnswerFieldForValidation, "label" | "options">,
  raw: string,
): string | null {
  const { text, byId, byLabel } = selectOptionMatches(field, raw);

  if (!byId || !byLabel || byId.id === byLabel.id) return null;

  return `"${text}" is ambiguous for ${field.label}: it is the id of option "${byId.label}" and the label of another option. Send ${selectAnswerJson(byId)} or ${selectAnswerJson(byLabel)}`;
}

function selectAnswerFromString(
  field: Pick<AnswerFieldForValidation, "options">,
  raw: string,
  keptOption: SelectAnswer | null,
): SelectAnswer | null {
  const { text, byId, byLabel } = selectOptionMatches(field, raw);

  if (byId && byLabel && byId.id !== byLabel.id) return null;

  const match = byId ?? byLabel;

  if (match) return { optionId: match.id, label: match.label };

  return keptOption && optionLabelKey(keptOption.label) === optionLabelKey(text)
    ? keptOption
    : null;
}

export function resolveAnswerString(
  field: Pick<AnswerFieldForValidation, "type" | "options">,
  raw: AnyParticipantAnswer,
  country: string,
  keptOption: SelectAnswer | null = null,
): AnyParticipantAnswer {
  if (
    raw === undefined ||
    raw === null ||
    raw === true ||
    raw === false ||
    isPhoneAnswer(raw) ||
    isPhoneAnswerInput(raw) ||
    isSelectAnswer(raw) ||
    isSelectLabelInput(raw)
  ) {
    return raw;
  }

  if (field.type === "select") return selectAnswerFromString(field, raw, keptOption) ?? raw;

  if (field.type === "phone") return phoneAnswerInputFromString(raw, country);

  return raw;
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

  if (isSelectLabelInput(value)) return value.unmatchedLabel.trim() !== "";

  if (isSelectAnswer(value)) return value.optionId !== "";

  return value.trim() !== "";
}

export function isAnswerEmpty(raw: AnyParticipantAnswer, fieldType: ParticipantFieldType): boolean {
  if (raw === undefined || raw === null) return true;

  if (raw === false) return fieldType === "checkbox";

  if (raw === true) return false;

  if (isPhoneAnswer(raw) || isPhoneAnswerInput(raw)) return phoneAnswerText(raw) === "";

  if (isSelectLabelInput(raw)) return raw.unmatchedLabel.trim() === "";

  if (isSelectAnswer(raw)) return raw.optionId === "";

  return raw.trim() === "";
}

const MAX_OPTION_LABELS_IN_ERROR = 10;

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
    if (isSelectLabelInput(raw)) {
      if (raw.unmatchedLabel.length > PARTICIPANT_ANSWER_MAX_CHARS) {
        return `${field.label} must be ${PARTICIPANT_ANSWER_MAX_CHARS} characters or fewer`;
      }

      if (keptOption && optionLabelKey(raw.unmatchedLabel) === optionLabelKey(keptOption.label)) {
        return null;
      }

      return `"${raw.unmatchedLabel}" is not one of the ${field.label} options`;
    }

    if (!isSelectAnswer(raw)) {
      const ambiguous =
        isYesNo || isPhoneAnswer(raw) || isPhoneAnswerInput(raw)
          ? null
          : ambiguousSelectOptionError(field, raw);

      if (ambiguous) return ambiguous;

      const labels = activeParticipantFieldOptions(field.options).map((option) => option.label);

      if (labels.length === 0) return `${field.label} must be one of its options`;

      const shown = labels.slice(0, MAX_OPTION_LABELS_IN_ERROR).join(", ");

      return `${field.label} must be one of its options: ${shown}${labels.length > MAX_OPTION_LABELS_IN_ERROR ? ", …" : ""}`;
    }

    if (raw.label.length > PARTICIPANT_ANSWER_MAX_CHARS) {
      return `${field.label} must be ${PARTICIPANT_ANSWER_MAX_CHARS} characters or fewer`;
    }

    if (archived) return null;

    if (activeParticipantFieldOptions(field.options).some((option) => option.id === raw.optionId))
      return null;

    if (keptOption && raw.optionId === keptOption.optionId) return null;

    return `"${raw.label}" is not one of the ${field.label} options`;
  }

  if (
    isYesNo ||
    isPhoneAnswer(raw) ||
    isPhoneAnswerInput(raw) ||
    isSelectAnswer(raw) ||
    isSelectLabelInput(raw)
  )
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

  if (isSelectLabelInput(raw)) return null;

  if (isPhoneAnswer(raw) || isSelectAnswer(raw)) return raw;

  if (isPhoneAnswerInput(raw)) return storedPhoneAnswer(raw);

  return raw.trim() === "" ? null : raw;
}

function answerTextLength(raw: AnyParticipantAnswer): number {
  if (isSelectLabelInput(raw)) return raw.unmatchedLabel.length;

  const stored = storedAnswerValue(raw);

  if (stored === null || stored === true || stored === false) return 0;

  if (isPhoneAnswer(stored)) return phoneAnswerText(stored).length;

  if (isSelectAnswer(stored)) return stored.label.length;

  return stored.length;
}

export function keptSelectAnswer(
  value: AnyParticipantAnswer,
  options?: ParticipantFieldOption[],
): SelectAnswer | null {
  if (!isSelectAnswer(value) || value.optionId === "") return null;

  return { optionId: value.optionId, label: selectAnswerLabel(options, value) };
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
      keptOption: keptSelectAnswer(keptAnswers[field._id], field.options),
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

export const participantAnswersByKeyOutputSchema = z.record(
  z.string(),
  z.union([z.string(), z.boolean()]),
);

export type ParticipantAnswersByKey = z.infer<typeof participantAnswersByKeyOutputSchema>;

export type ParticipantFieldKeyRef = {
  readonly id: string;
  readonly key: string;
  readonly archived: boolean;
  readonly options: readonly Pick<ParticipantFieldOption, "id" | "label">[];
};

export type SelectAnswerLabelSource = "currentOption" | "storedAnswer";

function participantAnswerOutputValue(
  value: ParticipantAnswerValue,
  field: ParticipantFieldKeyRef | undefined,
  selectLabelSource: SelectAnswerLabelSource,
): string | boolean | null {
  if (value === null || value === true || value === false) return value;

  if (isPhoneAnswer(value)) return phoneAnswerDisplay(value);

  if (isSelectAnswer(value)) {
    if (value.optionId === "") return null;

    if (selectLabelSource === "storedAnswer") return value.label;

    return field?.options.find((option) => option.id === value.optionId)?.label ?? value.label;
  }

  return value.trim() === "" ? null : value;
}

export function participantAnswersByFieldKey(
  fieldValues: Readonly<Record<string, { readonly value: ParticipantAnswerValue }>>,
  fields: readonly ParticipantFieldKeyRef[],
  selectLabelSource: SelectAnswerLabelSource,
): ParticipantAnswersByKey {
  const fieldsById = new Map(fields.map((field) => [field.id, field]));
  const answers: ParticipantAnswersByKey = {};

  for (const [fieldId, { value }] of Object.entries(fieldValues)) {
    const field = fieldsById.get(fieldId);
    const output = participantAnswerOutputValue(value, field, selectLabelSource);

    if (output !== null) answers[field?.key ?? fieldId] = output;
  }

  return answers;
}
