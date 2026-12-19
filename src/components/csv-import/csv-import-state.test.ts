import { describe, expect, it } from "vite-plus/test";
import {
  initialCsvImportState,
  csvImportReducer,
  csvImportView,
} from "@/components/csv-import/csv-import-state";
import type { CsvImportEvent, CsvImportState } from "@/components/csv-import/csv-import-state";

type Parsed = { rows: { email: string }[] };

const CSV: Parsed = { rows: [{ email: "ada@example.com" }, { email: "grace@example.com" }] };

function send(state: CsvImportState<Parsed>, event: CsvImportEvent<Parsed>) {
  return csvImportReducer(state, event);
}

function open(): CsvImportState<Parsed> {
  return send(initialCsvImportState<Parsed>(), { type: "opened" });
}

function parsed(mapped: boolean): CsvImportState<Parsed> {
  return send(send(open(), { type: "file-selected", request: 1 }), {
    type: "parse-succeeded",
    request: 1,
    csv: CSV,
    total: CSV.rows.length,
    mapped,
  });
}

const FAILURE = { rowNumber: 3, email: "bad@example.com", reason: "Invalid email" };

describe("csvImportReducer", () => {
  it("opens with no CSV and the import gate closed", () => {
    expect(csvImportView(open())).toEqual({
      open: true,
      csv: null,
      failedRows: [],
      progress: { total: 0, processed: 0, imported: 0 },
      importing: false,
      mapped: false,
    });
  });

  it("keeps a parsed CSV behind the mapping gate until the mapping is complete", () => {
    expect(csvImportView(parsed(false))).toMatchObject({ csv: CSV, mapped: false });
    expect(
      csvImportView(send(parsed(false), { type: "mapping-changed", complete: true })),
    ).toMatchObject({ csv: CSV, mapped: true });
  });

  it("closes the gate when a required mapping is removed", () => {
    const state = send(parsed(true), { type: "mapping-changed", complete: false });

    expect(csvImportView(state).mapped).toBe(false);
  });

  it("ignores an import that starts while the gate is closed", () => {
    const state = parsed(false);

    expect(send(state, { type: "import-started" })).toEqual(state);
  });

  it("discards a parse result from a superseded request", () => {
    const state = send(open(), { type: "file-selected", request: 2 });

    expect(
      send(state, {
        type: "parse-succeeded",
        request: 1,
        csv: CSV,
        total: CSV.rows.length,
        mapped: true,
      }),
    ).toEqual(state);
  });

  it("goes back to an open, empty gate when parsing fails", () => {
    const state = send(open(), { type: "file-selected", request: 1 });
    const failed = send(state, { type: "parse-failed", request: 1 });

    expect(csvImportView(failed)).toMatchObject({ open: true, csv: null, mapped: false });
  });

  it("accumulates batch progress and failure rows while importing", () => {
    const importing = send(parsed(true), { type: "import-started" });

    expect(csvImportView(importing).importing).toBe(true);

    const afterFirst = send(importing, {
      type: "batch-imported",
      batchSize: 1,
      result: { imported: 1, failed: [] },
    });

    const afterSecond = send(afterFirst, {
      type: "batch-imported",
      batchSize: 1,
      result: { imported: 0, failed: [FAILURE] },
    });

    expect(csvImportView(afterSecond)).toMatchObject({
      progress: { total: 2, processed: 2, imported: 1 },
      failedRows: [FAILURE],
    });
  });

  it("keeps the dialog open with the final progress after a clean import", () => {
    const importing = send(parsed(true), { type: "import-started" });

    const imported = send(importing, {
      type: "batch-imported",
      batchSize: 2,
      result: { imported: 2, failed: [] },
    });

    const success = send(imported, { type: "import-succeeded", close: false });

    expect(csvImportView(success)).toEqual({
      open: true,
      csv: null,
      failedRows: [],
      progress: { total: 2, processed: 2, imported: 2 },
      importing: false,
      mapped: false,
    });
  });

  it("closes after a clean import when the caller asks for it", () => {
    const importing = send(parsed(true), { type: "import-started" });

    expect(send(importing, { type: "import-succeeded", close: true })).toEqual({
      kind: "closed",
    });
  });

  it("keeps the CSV and the failed rows after a partial import", () => {
    const importing = send(parsed(true), { type: "import-started" });

    const partial = send(importing, {
      type: "batch-imported",
      batchSize: 2,
      result: { imported: 1, failed: [FAILURE] },
    });

    const failed = send(partial, { type: "import-partial" });

    expect(csvImportView(failed)).toMatchObject({
      open: true,
      csv: CSV,
      failedRows: [FAILURE],
      importing: false,
      mapped: true,
    });
    expect(send(failed, { type: "import-started" })).toMatchObject({
      kind: "importing",
      failedRows: [],
      progress: { total: 2, processed: 0, imported: 0 },
    });
  });

  it("drops the CSV after an aborted import that already imported rows", () => {
    const importing = send(parsed(true), { type: "import-started" });
    const aborted = send(importing, { type: "import-aborted", imported: 1 });

    expect(csvImportView(aborted)).toMatchObject({
      open: true,
      csv: null,
      importing: false,
      mapped: false,
    });
  });

  it("keeps the CSV and the gate after an aborted import that imported nothing", () => {
    const importing = send(parsed(true), { type: "import-started" });
    const aborted = send(importing, { type: "import-aborted", imported: 0 });

    expect(csvImportView(aborted)).toMatchObject({ csv: CSV, mapped: true });
  });

  it("refuses to close or pick another file while importing", () => {
    const importing = send(parsed(true), { type: "import-started" });

    expect(send(importing, { type: "closed" })).toBe(importing);
    expect(send(importing, { type: "file-selected", request: 2 })).toBe(importing);
  });
});
