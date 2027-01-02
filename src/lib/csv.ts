import { Data, Result } from "effect";
import Papa from "papaparse";
import { downloadBlob } from "@/lib/download";
import { formatDateTimeMinute } from "@/lib/format";
import { casesHandled } from "@/shared/defects";

/** Result of parsing a CSV file: its filename, trimmed header row, and non-empty data rows. */
export type ParsedCsv = {
  filename: string;
  headers: string[];
  rows: string[][];
};

/** Category of malformed CSV reported by PapaParse, with its two quote problems kept apart. */
export type CsvMalformedReason = "MissingQuotes" | "InvalidQuotes" | "Delimiter" | "FieldMismatch";

/** Failure when the browser cannot read a selected CSV file. */
export class CsvUnreadable extends Data.TaggedError("CsvUnreadable")<{
  readonly operation: "parseCsvFile";
  readonly reason: "ReadFailed";
  readonly filename: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure when PapaParse reports a malformed row or file. */
export class CsvMalformed extends Data.TaggedError("CsvMalformed")<{
  readonly operation: "parseCsvFile";
  readonly reason: CsvMalformedReason;
  readonly filename: string;
  readonly rowNumber: number | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure when a CSV file has an empty header row. */
export class CsvHeaderMissing extends Data.TaggedError("CsvHeaderMissing")<{
  readonly operation: "parseCsvFile";
  readonly reason: "MissingHeader";
  readonly filename: string;
  readonly message: string;
}> {}

/** Failure returned by `parseCsvFile`: an unreadable file, malformed rows, or a missing header. */
export type CsvParseError = CsvUnreadable | CsvMalformed | CsvHeaderMissing;

/** Also matches a trigger behind typed apostrophes, so that `'-` is escaped too and reads back with its own apostrophe. */
const FORMULA_TRIGGER = /^'*[=+\-@\t\r]/;

/** Line ending between CSV rows; join separately built chunks of one file with it, because the parser accepts only one line ending per file. */
export const CSV_LINE_ENDING = "\r\n";

/** Serialises rows to CSV text, escaping leading formula-trigger characters (`=`, `+`, `-`, `@`, tab, CR), even behind apostrophes, and returning `""` for empty input. */
export function buildCsv(data: unknown[][]): string {
  if (data.length === 0) return "";

  return Papa.unparse(data, { escapeFormulae: FORMULA_TRIGGER, newline: CSV_LINE_ENDING });
}

/** Removes the apostrophe `buildCsv` puts before a formula trigger. */
function unescapeFormula(cell: string): string {
  return cell.startsWith("'") && FORMULA_TRIGGER.test(cell.slice(1)) ? cell.slice(1) : cell;
}

/** Formats headers and rows as CSV text, prepending `headers` unless `options.includeHeader` is `false`. */
export function buildCsvTable(
  headers: readonly string[],
  rows: readonly unknown[][],
  options: { includeHeader?: boolean } = {},
): string {
  const data = rows.map((row) => [...row]);

  return buildCsv(options.includeHeader === false ? data : [[...headers], ...data]);
}

/** Wraps CSV text in a UTF-8 `Blob` prefixed with a byte-order mark for spreadsheet compatibility. */
export function csvBlob(csv: string) {
  return new Blob([Papa.BYTE_ORDER_MARK, csv], { type: "text/csv;charset=utf-8" });
}

/** Triggers a browser file download of CSV text as `filename` with a UTF-8 BOM. */
export function downloadCsv(csv: string, filename: string) {
  downloadBlob(csvBlob(csv), filename);
}

/** Builds a `<slug>-<suffix>.csv` filename, sanitising `slug` (not `suffix`) and falling back to `"event"` when it sanitises to empty. */
export function csvFilename(slug: string, suffix: string) {
  const safeSlug =
    slug
      .replaceAll(/[^a-z0-9-]+/gi, "-")
      .replaceAll(/^-+|-+$/g, "")
      .toLowerCase() || "event";

  return `${safeSlug}-${suffix}.csv`;
}

/** Normalises a CSV column header for matching by lowercasing and stripping everything except letters and digits, in any script. */
export function normalizeCsvHeader(value: string) {
  return value
    .normalize("NFC")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

/**
 * Parses a CSV `File` into `ParsedCsv`, skipping empty lines/rows and undoing `buildCsv`'s formula escaping.
 *
 * @returns The parsed CSV, or fails with `CsvUnreadable` when the browser cannot read the file, `CsvHeaderMissing` when the file has no header row (including an empty or whitespace-only file), or `CsvMalformed` when PapaParse reports a malformed row or file. A defect thrown while handling the parsed rows or a read failure rejects the promise.
 */
export function parseCsvFile(file: File): Promise<Result.Result<ParsedCsv, CsvParseError>> {
  return new Promise((resolve, reject) => {
    const settle = (parsed: () => Result.Result<ParsedCsv, CsvParseError>) => {
      try {
        resolve(parsed());
      } catch (defect) {
        reject(
          defect instanceof Error
            ? defect
            : new Error("CSV parse handling failed", { cause: defect }),
        );
      }
    };

    Papa.parse<string[]>(file, {
      skipEmptyLines: "greedy",
      complete: (result) => {
        settle(() => parsedCsvResult(file, result));
      },
      error: (cause) => {
        settle(() =>
          Result.fail(
            new CsvUnreadable({
              operation: "parseCsvFile",
              reason: "ReadFailed",
              filename: file.name,
              message: "PapaParse could not read the CSV file",
              cause,
            }),
          ),
        );
      },
    });
  });
}

function malformedReason(code: Papa.ParseError["code"]): CsvMalformedReason {
  switch (code) {
    case "MissingQuotes":
    case "InvalidQuotes":
      return code;
    case "UndetectableDelimiter":
      return "Delimiter";
    case "TooFewFields":
    case "TooManyFields":
      return "FieldMismatch";
    default:
      return casesHandled(code, "Unknown PapaParse error code");
  }
}

/**
 * Builds the parse result from PapaParse's output, failing with its first reported error. PapaParse
 * lists errors in the order it finds them, so a stray quote that leaves its field open reports
 * `InvalidQuotes` before `MissingQuotes` on the same row, and the copy for `InvalidQuotes` covers both fixes.
 */
function parsedCsvResult(
  file: File,
  result: Papa.ParseResult<string[]>,
): Result.Result<ParsedCsv, CsvParseError> {
  const oneColumn = result.data.every((row) => row.length <= 1);

  const parseError = result.errors.find(
    (error) => !(oneColumn && error.code === "UndetectableDelimiter"),
  );

  if (parseError) {
    const row = parseError.row === undefined ? "" : ` on row ${parseError.row + 1}`;

    return Result.fail(
      new CsvMalformed({
        operation: "parseCsvFile",
        reason: malformedReason(parseError.code),
        filename: file.name,
        rowNumber: parseError.row === undefined ? undefined : parseError.row + 1,
        message: `CSV is malformed: PapaParse ${parseError.code}${row}: ${parseError.message}`,
        cause: parseError,
      }),
    );
  }

  const [rawHeaders, ...rows] = result.data;
  const headers = (rawHeaders ?? []).map((header) => unescapeFormula((header ?? "").trim()));

  if (headers.every((header) => header === "")) {
    return Result.fail(
      new CsvHeaderMissing({
        operation: "parseCsvFile",
        reason: "MissingHeader",
        filename: file.name,
        message: "CSV has no header names in its first row",
      }),
    );
  }

  return Result.succeed({
    filename: file.name,
    headers,
    rows: rows
      .filter((row) => row.some((cell) => (cell ?? "").trim() !== ""))
      .map((row) => row.map(unescapeFormula)),
  });
}

/** Formats an epoch-millisecond timestamp in `timeZone` as `YYYY-MM-DD HH:mm`, returning `""` when `undefined`. */
export function formatCsvDateTime(ts: number | undefined, timeZone: string): string {
  return ts === undefined ? "" : formatDateTimeMinute(ts, timeZone);
}

/** Appends the IANA `timeZone` in parentheses to a CSV timestamp column label. */
export function csvDateTimeHeader(label: string, timeZone: string): string {
  return `${label} (${timeZone})`;
}
