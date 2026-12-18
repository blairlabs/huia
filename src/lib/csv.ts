import Papa from "papaparse";
import { downloadBlob } from "@/lib/download";
import { formatDateTimeMinute } from "@/lib/format";

/** Result of parsing a CSV file: its filename, trimmed header row, and non-empty data rows. */
export type ParsedCsv = {
  filename: string;
  headers: string[];
  rows: string[][];
};

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/** Serialises rows to CSV text, escaping leading formula-trigger characters (`=`, `+`, `-`, `@`, tab, CR) and returning `""` for empty input. */
export function buildCsv(data: unknown[][]): string {
  if (data.length === 0) return "";

  return Papa.unparse(data, { escapeFormulae: FORMULA_TRIGGER });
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

/** Normalises a CSV column header for matching by lowercasing and stripping everything except ASCII letters and digits. */
export function normalizeCsvHeader(value: string) {
  return value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "");
}

/** Parses a CSV `File` into `ParsedCsv`, skipping empty lines/rows and rejecting on parse errors or an empty header row. */
export function parseCsvFile(file: File): Promise<ParsedCsv> {
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      skipEmptyLines: "greedy",
      complete: (result) => {
        const [parseError] = result.errors;

        if (parseError) {
          const row = parseError.row === undefined ? "" : ` on row ${parseError.row + 1}`;
          reject(new Error(`CSV parse error${row}: ${parseError.message}`));

          return;
        }

        const [rawHeaders, ...rows] = result.data;
        const headers = (rawHeaders ?? []).map((header) => (header ?? "").trim());

        if (headers.every((header) => header === "")) {
          reject(new Error("CSV must include a header row"));

          return;
        }

        resolve({
          filename: file.name,
          headers,
          rows: rows.filter((row) => row.some((cell) => (cell ?? "").trim() !== "")),
        });
      },
      error: reject,
    });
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
