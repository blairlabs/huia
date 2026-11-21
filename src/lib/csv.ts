import Papa from "papaparse";
import { downloadBlob } from "@/lib/download";
import { formatDateTimeMinute } from "@/lib/format";

export type ParsedCsv = {
  filename: string;
  headers: string[];
  rows: string[][];
};

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

export function buildCsv(data: unknown[][]): string {
  if (data.length === 0) return "";

  return Papa.unparse(data, { escapeFormulae: FORMULA_TRIGGER });
}

export function buildCsvTable(
  headers: readonly string[],
  rows: readonly unknown[][],
  options: { includeHeader?: boolean } = {},
): string {
  const data = rows.map((row) => [...row]);

  return buildCsv(options.includeHeader === false ? data : [[...headers], ...data]);
}

export function csvBlob(csv: string) {
  return new Blob([Papa.BYTE_ORDER_MARK, csv], { type: "text/csv;charset=utf-8" });
}

export function downloadCsv(csv: string, filename: string) {
  downloadBlob(csvBlob(csv), filename);
}

export function csvFilename(slug: string, suffix: string) {
  const safeSlug =
    slug
      .replaceAll(/[^a-z0-9-]+/gi, "-")
      .replaceAll(/^-+|-+$/g, "")
      .toLowerCase() || "event";

  return `${safeSlug}-${suffix}.csv`;
}

export function normalizeCsvHeader(value: string) {
  return value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "");
}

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

export function formatCsvDateTime(ts: number | undefined, timeZone: string): string {
  return ts === undefined ? "" : formatDateTimeMinute(ts, timeZone);
}

export function csvDateTimeHeader(label: string, timeZone: string): string {
  return `${label} (${timeZone})`;
}
