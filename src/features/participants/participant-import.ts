import { Data, Result } from "effect";
import { normalizeCsvHeader } from "@/lib/csv";
import type { ParsedCsv } from "@/lib/csv";
import type { ParticipantField } from "@/features/participants/participant-types";
import { casesHandled } from "@/shared/defects";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import { activeParticipantFieldOptions, optionLabelKey } from "@/shared/participant-fields";

/** Maximum number of rows an update by Registration ID import may change. */
export const ID_IMPORT_LIMIT = 500;

/** Failure when an update by Registration ID exceeds the row limit. */
export class ParticipantImportLimitExceeded extends Data.TaggedError(
  "ParticipantImportLimitExceeded",
)<{
  readonly operation: "checkParticipantImportLimit";
  readonly reason: "RowLimitExceeded";
  readonly limit: number;
  readonly rowCount: number;
  readonly message: string;
}> {}

/**
 * Checks an update by Registration ID import against the row limit.
 *
 * @returns `true` when the import is within the limit, or fails with `ParticipantImportLimitExceeded` when a Registration ID update has more than 500 rows.
 */
export function checkParticipantImportLimit(
  hasRegistrationId: boolean,
  rowCount: number,
): Result.Result<true, ParticipantImportLimitExceeded> {
  if (hasRegistrationId && rowCount > ID_IMPORT_LIMIT) {
    return Result.fail(
      new ParticipantImportLimitExceeded({
        operation: "checkParticipantImportLimit",
        reason: "RowLimitExceeded",
        limit: ID_IMPORT_LIMIT,
        rowCount,
        message: `Update by Registration ID has ${rowCount} rows, over the ${ID_IMPORT_LIMIT}-row limit`,
      }),
    );
  }

  return Result.succeed(true);
}

type ImportField = Pick<
  ParticipantField,
  "_id" | "key" | "label" | "type" | "required" | "options"
>;

/** Column index, as a string, chosen for each import target: `registrationId`, `name`, `email` or a Participant Field; blank when none is. */
export type MappingState = Record<string, string>;

/** Key of a Participant Field in `MappingState`. */
export function targetForField(field: ImportField) {
  return `field:${field._id}`;
}

function headerValue(row: string[], indexValue: string | undefined) {
  if (!indexValue) return "";
  const index = Number(indexValue);

  if (!Number.isInteger(index)) return "";

  return row[index] ?? "";
}

function checkboxValue(raw: string): ParticipantAnswerInput {
  const value = raw.trim().toLowerCase();

  if (value === "") return null;

  if (["1", "true", "yes", "y", "checked"].includes(value)) return true;

  if (["0", "false", "no", "n", "unchecked"].includes(value)) return false;

  return raw.trim();
}

function answerValue(
  field: ImportField,
  raw: string,
  phoneCountry: string,
): ParticipantAnswerInput {
  switch (field.type) {
    case "checkbox":
      return checkboxValue(raw);
    case "phone":
      return { country: phoneCountry, text: raw.trim() };
    case "select": {
      const label = raw.trim();

      if (label === "") return null;

      const option = activeParticipantFieldOptions(field.options).find(
        (candidate) => optionLabelKey(candidate.label) === optionLabelKey(label),
      );

      return option ? { optionId: option.id, label: option.label } : { unmatchedLabel: label };
    }

    case "text":
    case "textarea":
      return raw.trim();
    default:
      return casesHandled(field.type);
  }
}

/**
 * Match a file's columns to the Registration ID, name, email and Participant Fields by header, giving each column to one target.
 *
 * An exact label wins over a similar one, and a label over a key. An export puts its Participant Field columns last and in order, so fields are matched from the last to the first, each taking the last free column.
 */
export function autoMappings(headers: string[], fields: ImportField[]) {
  const normalized = headers.map(normalizeCsvHeader);
  const taken = new Set<number>();
  const mappings: MappingState = {};

  function assign(target: string, index: number) {
    mappings[target] = index === -1 ? "" : String(index);

    if (index !== -1) taken.add(index);
  }

  function assignPerson(target: string, candidates: string[]) {
    assign(
      target,
      normalized.findIndex((header) => candidates.includes(header)),
    );
  }

  function assignFields(columns: string[], headerFor: (field: ImportField) => string) {
    for (const field of fields.toReversed()) {
      const target = targetForField(field);
      const wanted = headerFor(field);

      if (mappings[target] || wanted === "") continue;

      assign(
        target,
        columns.findLastIndex((column, index) => column === wanted && !taken.has(index)),
      );
    }
  }

  assignPerson("registrationId", ["registrationid"]);
  assignPerson("name", ["name", "fullname", "attendeename", "participantname"]);
  assignPerson("email", ["email", "emailaddress", "attendeeemail", "participantemail"]);
  assignFields(headers, (field) => field.label);
  assignFields(normalized, (field) => normalizeCsvHeader(field.label));
  assignFields(normalized, (field) => normalizeCsvHeader(field.key));

  return mappings;
}

/** Report whether the mapped columns are enough to import: a Registration ID, or a name, email and every required field. */
export function mappingComplete(mappings: MappingState, fields: ImportField[]) {
  if (mappings.registrationId) return true;

  if (!mappings.name || !mappings.email) return false;

  return fields.every((field) => !field.required || Boolean(mappings[targetForField(field)]));
}

/** Read each CSV row into the person and answers the import mutations take, leaving out unmapped fields and those whose cell a short row lacks, so that only an explicit blank clears an answer. */
export function buildRows(
  csv: ParsedCsv,
  mappings: MappingState,
  fields: ImportField[],
  phoneCountry: string,
) {
  return csv.rows.map((row, index) => {
    const answers = fields.reduce<Record<string, ParticipantAnswerInput>>((acc, field) => {
      const column = mappings[targetForField(field)];
      const cell = column ? row[Number(column)] : undefined;

      if (cell !== undefined) acc[field._id] = answerValue(field, cell, phoneCountry);

      return acc;
    }, {});

    return {
      rowNumber: index + 2,
      registrationId: headerValue(row, mappings.registrationId),
      attendeeName: headerValue(row, mappings.name),
      attendeeEmail: headerValue(row, mappings.email),
      answers,
    };
  });
}
