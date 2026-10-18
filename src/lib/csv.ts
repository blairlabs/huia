import Papa from "papaparse";
import { downloadBlob } from "@/lib/download";

export type ParsedCsv = {
  filename: string;
  headers: string[];
  rows: string[][];
};

/** Serialise rows to CSV, neutralising spreadsheet formula injection. */
export function buildCsv(data: unknown[][]): string {
  if (data.length === 0) return "";
  return Papa.unparse(data, { escapeFormulae: true });
}

export function downloadCsv(csv: string, filename: string) {
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), filename);
}

/** `<slug>-<suffix>.csv` with the slug reduced to filename-safe characters. */
export function csvFilename(slug: string, suffix: string) {
  const safeSlug =
    slug
      .replace(/[^a-z0-9-]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "event";
  return `${safeSlug}-${suffix}.csv`;
}

/** Lowercase and strip punctuation so "E-mail Address" matches "emailaddress". */
export function normalizeCsvHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Parse a CSV upload into a header row plus non-blank data rows. */
export function parseCsvFile(file: File): Promise<ParsedCsv> {
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      skipEmptyLines: "greedy",
      complete: (result) => {
        const [parseError] = result.errors;
        if (parseError) {
          const row = typeof parseError.row === "number" ? ` on row ${parseError.row + 1}` : "";
          reject(new Error(`CSV parse error${row}: ${parseError.message}`));
          return;
        }
        const [rawHeaders, ...rows] = result.data;
        const headers = (rawHeaders ?? []).map((header) => String(header ?? "").trim());
        if (headers.length === 0 || headers.every((header) => header === "")) {
          reject(new Error("CSV must include a header row"));
          return;
        }
        resolve({
          filename: file.name,
          headers,
          rows: rows.filter((row) => row.some((cell) => String(cell ?? "").trim() !== "")),
        });
      },
      error: reject,
    });
  });
}
