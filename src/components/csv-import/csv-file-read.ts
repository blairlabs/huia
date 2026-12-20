import { Match, Result } from "effect";
import type { CsvMalformed, CsvParseError } from "@/lib/csv";
import type { WaitlistCsvColumnsMissing } from "@/features/waitlist/waitlist-csv";
import type { ParticipantImportLimitExceeded } from "@/features/participants/participant-import";
import { casesHandled } from "@/shared/defects";

/** An expected CSV import failure: the file cannot be parsed, lacks required columns, or has too many rows. */
export type CsvImportError =
  | CsvParseError
  | WaitlistCsvColumnsMissing
  | ParticipantImportLimitExceeded;

const FIX_THE_FILE = "Fix the file, then choose it again.";

function malformedCsvMessage(error: CsvMalformed): string {
  const row = error.rowNumber === undefined ? "a row" : `row ${error.rowNumber}`;

  switch (error.reason) {
    case "MissingQuotes":
      return `CSV has an unclosed quote on ${row}. ${FIX_THE_FILE}`;
    case "InvalidQuotes":
      return `CSV has a misplaced quote on ${row}. Check that the field has a closing quote and double any quotes that are part of its value, then choose the file again.`;
    case "Delimiter":
      return `The CSV column separator could not be detected. ${FIX_THE_FILE}`;
    case "FieldMismatch":
      return `CSV ${row} has a different number of columns from the header. ${FIX_THE_FILE}`;
    default:
      return casesHandled(error.reason, "Unknown malformed CSV reason");
  }
}

function missingColumnsMessage(error: WaitlistCsvColumnsMissing): string {
  if (error.missingColumns.length > 1) {
    return "CSV must include Name and Email columns. Add them and choose the file again.";
  }

  const column = error.missingColumns[0] === "Email" ? "an Email" : "a Name";

  return `CSV must include ${column} column. Add it and choose the file again.`;
}

/** Translates a CSV import failure into the message shown in the import dialog. */
export function csvImportFailureMessage(error: CsvImportError): string {
  return Match.valueTags(error, {
    CsvUnreadable: () => "Could not read CSV. Choose the file again.",
    CsvMalformed: malformedCsvMessage,
    CsvHeaderMissing: () => "CSV must include a header row. Add one, then choose the file again.",
    WaitlistCsvColumnsMissing: missingColumnsMessage,
    ParticipantImportLimitExceeded: ({ limit }) =>
      `Cannot update more than ${limit} registrations at once. Split the file into files of ${limit} rows or fewer.`,
  });
}

/** Outcome of reading a selected CSV file for preview: either a ready file or an expected failure message. */
export type CsvFileReadOutcome<TCsv> =
  | { readonly kind: "failed"; readonly message: string }
  | {
      readonly kind: "parsed";
      readonly csv: TCsv;
      readonly total: number;
      readonly mapped: boolean;
    };

/**
 * Reads and maps a selected CSV file, returning expected parse and mapping failures as values.
 *
 * @returns The parsed file with its row count and mapping gate, the `csvImportFailureMessage` of an expected failure, or `undefined` when `isCurrent` reports the read is stale before rows are built or mappings applied. Defects thrown by the callbacks reject the promise.
 */
export async function readCsvFile<TCsv, TRow>(
  file: File,
  {
    parse,
    buildRows,
    onParsed,
    isCurrent,
  }: {
    parse: (file: File) => Promise<Result.Result<TCsv, CsvImportError>>;
    buildRows: (csv: TCsv) => TRow[];
    onParsed?: (csv: TCsv) => Result.Result<boolean, CsvImportError>;
    isCurrent: () => boolean;
  },
): Promise<CsvFileReadOutcome<TCsv> | undefined> {
  const parsed = await parse(file);

  if (!isCurrent()) return undefined;

  if (Result.isFailure(parsed))
    return { kind: "failed", message: csvImportFailureMessage(parsed.failure) };

  const csv = parsed.success;
  const total = buildRows(csv).length;
  const onParsedResult = onParsed?.(csv);

  if (onParsedResult !== undefined && Result.isFailure(onParsedResult)) {
    return { kind: "failed", message: csvImportFailureMessage(onParsedResult.failure) };
  }

  return {
    kind: "parsed",
    csv,
    total,
    mapped: onParsedResult === undefined ? true : onParsedResult.success,
  };
}
