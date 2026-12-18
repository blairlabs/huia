import { Result } from "effect";

/** A CSV import failure carrying the user-facing message shown in the import dialog. */
export type CsvImportError = {
  readonly message: string;
};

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
 * @returns The parsed file with its row count and mapping gate, the user-facing message from an expected failure, or `undefined` when `isCurrent` reports the read is stale before rows are built or mappings applied. Defects thrown by the callbacks reject the promise.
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

  if (Result.isFailure(parsed)) return { kind: "failed", message: parsed.failure.message };

  const csv = parsed.success;
  const total = buildRows(csv).length;
  const onParsedResult = onParsed?.(csv);

  if (onParsedResult !== undefined && Result.isFailure(onParsedResult)) {
    return { kind: "failed", message: onParsedResult.failure.message };
  }

  return {
    kind: "parsed",
    csv,
    total,
    mapped: onParsedResult === undefined ? true : onParsedResult.success,
  };
}
