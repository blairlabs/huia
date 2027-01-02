import { z } from "zod";
import * as Equal from "effect/Equal";
import * as Predicate from "effect/Predicate";
import type { RefinementCtx } from "zod";
import type { Doc } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";
import { PARTICIPANT_ANSWER_MAX_CHARS, PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS } from "@/shared/limits";
import { activeParticipantFieldOptions, optionLabelKey } from "@/shared/participant-fields";
import type { ParticipantFieldOption, ParticipantFieldType } from "@/shared/participant-fields";
import {
  isPhoneAnswer,
  isPhoneAnswerInput,
  phoneAnswerDisplay,
  phoneAnswerError,
  phoneAnswerText,
  phoneCountryFromInternational,
  storedPhoneAnswer,
} from "@/shared/phone";

/** Raw phone text and its parsing country; this shape does not validate the number or country code. */
export const phoneAnswerInputSchema = z.object({ country: z.string().min(1), text: z.string() });

/** Stored phone shape; checks that `e164` is a string without enforcing E.164 formatting. */
export const phoneAnswerSchema = z.object({ country: z.string().min(1), e164: z.string() });

/** Require a nonempty option ID and a string label without checking either against the field. */
export const selectAnswerSchema = z.object({ optionId: z.string().min(1), label: z.string() });

/** A choice by option ID, with a stored label to use when the option cannot be looked up. */
export type SelectAnswer = z.infer<typeof selectAnswerSchema>;

/** Accept a nonempty unmatched label as input without resolving it to an option. */
export const selectLabelInputSchema = z.object({ unmatchedLabel: z.string().min(1) });

/** A label-only input that can preserve an existing choice when its label matches. */
export type SelectLabelInput = z.infer<typeof selectLabelInputSchema>;

/** Check submitted answer shapes without enforcing the field type, requiredness, or allowed choices. */
export const participantAnswerInputSchema = z.union([
  z.string(),
  z.boolean(),
  z.null(),
  phoneAnswerInputSchema,
  selectAnswerSchema,
  selectLabelInputSchema,
]);

/** Check storage shapes, excluding raw phone text and unmatched select-label inputs. */
export const participantAnswerValueSchema = z.union([
  z.string(),
  z.boolean(),
  z.null(),
  phoneAnswerSchema,
  selectAnswerSchema,
]);

/** A submitted answer before field-specific validation and conversion for storage. */
export type ParticipantAnswerInput = z.infer<typeof participantAnswerInputSchema>;

/** A storage-shaped answer, with `null` for no answer and booleans retained for checkboxes. */
export type ParticipantAnswerValue = z.infer<typeof participantAnswerValueSchema>;

/** Input and stored answers plus `undefined` for an omitted answer. */
export type AnyParticipantAnswer = ParticipantAnswerInput | ParticipantAnswerValue | undefined;

/** Recognise the option ID and label shape, even when the ID is empty or unknown to the field. */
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

/** Recognise a string `unmatchedLabel` without requiring it to be nonempty or to match an option. */
export function isSelectLabelInput(value: AnyParticipantAnswer): value is SelectLabelInput {
  return (
    typeof value === "object" &&
    value !== null &&
    "unmatchedLabel" in value &&
    typeof value.unmatchedLabel === "string"
  );
}

/** Prefer the label for the answer's ID, including removed options, and fall back to its stored label. */
export function selectAnswerLabel(
  options: ParticipantFieldOption[] | undefined,
  value: SelectAnswer,
): string {
  return options?.find((option) => option.id === value.optionId)?.label ?? value.label;
}

function selectAnswerFromString(
  field: Pick<AnswerFieldForValidation, "options">,
  raw: string,
  keptOption: SelectAnswer | null,
): SelectAnswer | null {
  const text = raw.trim();
  const options = activeParticipantFieldOptions(field.options);

  const byLabel = options.find((option) => optionLabelKey(option.label) === optionLabelKey(text));

  if (byLabel) return { optionId: byLabel.id, label: byLabel.label };

  if (keptOption && optionLabelKey(keptOption.label) === optionLabelKey(text)) return keptOption;

  const byId = options.find((option) => option.id === text);

  return byId ? { optionId: byId.id, label: byId.label } : null;
}

/**
 * Resolve select text by normalised active label, then kept label if supplied, then active ID.
 * Leave unmatched text for validation. Phone text uses an inferred international country when available,
 * otherwise the supplied country. Other strings and all non-string answers pass through unchanged.
 */
export function resolveAnswerString<Raw extends AnyParticipantAnswer>(
  field: Pick<AnswerFieldForValidation, "type" | "options">,
  raw: Raw,
  country: string,
  keptOption: SelectAnswer | null = null,
): Raw | ParticipantAnswerInput {
  if (!Predicate.isString(raw)) return raw;

  switch (field.type) {
    case "select":
      return selectAnswerFromString(field, raw, keptOption) ?? raw;
    case "phone":
      return { country: phoneCountryFromInternational(raw) ?? country, text: raw };
    case "text":
    case "textarea":
    case "checkbox":
      return raw;
    default:
      return casesHandled(field.type);
  }
}

/** Parse submitted answers keyed by field ID without checking that the keys name known fields. */
export const participantAnswersSchema = z.record(z.string(), participantAnswerInputSchema);

/** Field metadata needed for per-answer validation and for reporting issues by ID. */
export type AnswerFieldForValidation = Pick<
  Doc<"participantFields">,
  "_id" | "label" | "type" | "required" | "options"
>;

/** Presence check for answer counts, not validation: `false` is absent, selects count by ID, and phones by nonempty answer text. */
export function answerHasValue(value: AnyParticipantAnswer): boolean {
  if (value === undefined || value === null || value === false) return false;

  if (value === true) return true;

  if (isPhoneAnswer(value) || isPhoneAnswerInput(value)) return phoneAnswerText(value) !== "";

  if (isSelectLabelInput(value)) return value.unmatchedLabel.trim() !== "";

  if (isSelectAnswer(value)) return value.optionId !== "";

  return value.trim() !== "";
}

/** Check emptiness without validating the type; `false` is empty only for checkbox fields. */
export function isAnswerEmpty(raw: AnyParticipantAnswer, fieldType: ParticipantFieldType): boolean {
  return raw === false ? fieldType === "checkbox" : !answerHasValue(raw);
}

const MAX_OPTION_LABELS_IN_ERROR = 10;

function answerTypeError(
  field: AnswerFieldForValidation,
  raw: AnyParticipantAnswer,
  { archived, keptOption }: { archived: boolean; keptOption: SelectAnswer | null },
): string | null {
  if (raw === undefined || raw === null) return null;

  const isYesNo = raw === true || raw === false;

  switch (field.type) {
    case "checkbox":
      return isYesNo ? null : `${field.label} must be a yes/no value`;
    case "phone": {
      if (!isPhoneAnswer(raw) && !isPhoneAnswerInput(raw))
        return `${field.label} must be a phone number`;

      return phoneAnswerError(field.label, raw);
    }

    case "select": {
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

    case "text":
    case "textarea": {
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

    default:
      return casesHandled(field.type);
  }
}

/**
 * Check type and content before requiredness without resolving raw strings. Return `null` on success.
 * Archived fields skip requiredness for every type, and membership checks for ID-based selects only.
 * A supplied kept choice can still match by ID or by an unmatched label that normalises to its label.
 */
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

/** Validation message when the combined answer text exceeds its character budget. */
export const PARTICIPANT_ANSWERS_TOTAL_MESSAGE = `Answers must be ${PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS} characters or fewer in total`;

/**
 * Convert raw phone text to a stored number, or `null` if it cannot be stored.
 * Trim text, and map missing answers, blank text and unmatched labels to `null`; leave other values unchanged.
 * This does not enforce field rules or resolve select labels.
 */
export function storedAnswerValue(raw: AnyParticipantAnswer): ParticipantAnswerValue {
  if (raw === undefined || raw === null || raw === true || raw === false) return raw ?? null;

  if (isSelectLabelInput(raw)) return null;

  if (isPhoneAnswer(raw) || isSelectAnswer(raw)) return raw;

  if (isPhoneAnswerInput(raw)) return storedPhoneAnswer(raw);

  return raw.trim() || null;
}

/** Whether two answers would be stored alike: empty answers match each other, and choices match by option ID. */
export function sameAnswer(a: AnyParticipantAnswer, b: AnyParticipantAnswer): boolean {
  const [first, second] = [storedAnswerValue(a), storedAnswerValue(b)];

  if (!answerHasValue(first) && !answerHasValue(second)) return true;

  if (isSelectAnswer(first) && isSelectAnswer(second)) return first.optionId === second.optionId;

  return Equal.equals(first, second);
}

function answerTextLength(raw: AnyParticipantAnswer): number {
  if (isSelectLabelInput(raw)) return raw.unmatchedLabel.length;

  const stored = storedAnswerValue(raw);

  if (stored === null || stored === true || stored === false) return 0;

  if (isPhoneAnswer(stored)) return phoneAnswerText(stored).length;

  if (isSelectAnswer(stored)) return stored.label.length;

  return stored.length;
}

/** Recover a choice with its current label if available, or return `null` if it has no option ID. */
export function keptSelectAnswer(
  value: AnyParticipantAnswer,
  options?: ParticipantFieldOption[],
): SelectAnswer | null {
  if (!isSelectAnswer(value) || value.optionId === "") return null;

  return { optionId: value.optionId, label: selectAnswerLabel(options, value) };
}

/**
 * Check the combined UTF-16 length of nonblank text, stored phone strings, select labels and raw
 * unmatched labels. Unmatched labels count even though they store as `null`; booleans and other
 * values that convert to `null` cost nothing. Exactly the limit is allowed.
 */
export function answersExceedTotal(values: Iterable<AnyParticipantAnswer>): boolean {
  let total = 0;

  for (const raw of values) total += answerTextLength(raw);

  return total > PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS;
}

/**
 * Add Zod issues under `answers` by field ID. Treat every supplied field as active and ignore
 * unknown keys. Kept choices relax matching but do not fill omissions. Count supplied answers
 * even when invalid, attaching any total-budget issue to the last field with countable text.
 */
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

/** Output shape for flattened answers: strings and booleans, with missing answers omitted rather than `null`. */
export const participantAnswersByKeyOutputSchema = z.record(
  z.string(),
  z.union([z.string(), z.boolean()]),
);

/** Display-ready answers keyed by Participant Field key, with field IDs as a fallback. */
export type ParticipantAnswersByKey = z.infer<typeof participantAnswersByKeyOutputSchema>;

/** Maps an Event's field ID to its external key, archive status and option labels. */
export type ParticipantFieldKeyRef = {
  readonly id: string;
  readonly key: string;
  readonly archived: boolean;
  readonly options: readonly Pick<ParticipantFieldOption, "id" | "label">[];
};

/** Choose the current option label with stored fallback, or use the stored label without a lookup. */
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

/**
 * Flatten stored answers by field key (or ID if metadata is missing), without filtering archived
 * fields. Omit `null`, blank plain text and choices with empty IDs; keep booleans. Format parseable
 * phones internationally, otherwise use the stored string. Use the requested select-label source.
 */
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
