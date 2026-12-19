import { casesHandled } from "@/shared/defects";

/** Row-level failure record from a CSV import batch, containing `rowNumber`, `email`, and failure `reason`. */
export type CsvImportFailure = {
  rowNumber: number;
  email: string;
  reason: string;
};

/** Counters tracking total, processed, and successfully imported rows during a CSV import. */
export type CsvImportProgress = {
  total: number;
  processed: number;
  imported: number;
};

/** Outcome of importing one CSV batch, reporting the `imported` count and row-level `failed` entries. */
export type CsvImportBatchResult = {
  imported: number;
  failed: CsvImportFailure[];
};

/**
 * Discriminated union representing the CSV import state machine across closed, parsing,
 * unmapped/mapped preview, active importing, partial failure, and success states.
 */
export type CsvImportState<TCsv> =
  | { kind: "closed" }
  | { kind: "parsing"; request: number }
  | { kind: "parsed-unmapped"; csv: TCsv | null; progress: CsvImportProgress }
  | { kind: "parsed-mapped"; csv: TCsv; progress: CsvImportProgress }
  | {
      kind: "importing";
      csv: TCsv;
      progress: CsvImportProgress;
      failedRows: CsvImportFailure[];
    }
  | {
      kind: "partial-failure";
      csv: TCsv | null;
      progress: CsvImportProgress;
      failedRows: CsvImportFailure[];
      mapped: boolean;
    }
  | { kind: "success"; progress: CsvImportProgress };

/** Events dispatched to `csvImportReducer` to drive CSV parsing, column mapping, batched importing, and dialog open/close transitions. */
export type CsvImportEvent<TCsv> =
  | { type: "opened" }
  | { type: "closed" }
  | { type: "file-selected"; request: number }
  | { type: "parse-succeeded"; request: number; csv: TCsv; total: number; mapped: boolean }
  | { type: "parse-failed"; request: number }
  | { type: "mapping-changed"; complete: boolean }
  | { type: "import-started" }
  | { type: "batch-imported"; batchSize: number; result: CsvImportBatchResult }
  | { type: "import-succeeded"; close: boolean }
  | { type: "import-partial" }
  | { type: "import-aborted"; imported: number };

/** Derived UI view model produced by `csvImportView` from a `CsvImportState`. */
export type CsvImportView<TCsv> = {
  open: boolean;
  csv: TCsv | null;
  failedRows: CsvImportFailure[];
  progress: CsvImportProgress;
  importing: boolean;
  mapped: boolean;
};

const EMPTY_PROGRESS: CsvImportProgress = { total: 0, processed: 0, imported: 0 };

const EMPTY_FAILURES: CsvImportFailure[] = [];

/** Create the initial closed `CsvImportState`. */
export function initialCsvImportState<TCsv>(): CsvImportState<TCsv> {
  return { kind: "closed" };
}

function freshProgress(total: number): CsvImportProgress {
  return { total, processed: 0, imported: 0 };
}

function changeMapping<TCsv>(state: CsvImportState<TCsv>, complete: boolean): CsvImportState<TCsv> {
  if (state.kind === "parsed-unmapped") {
    return complete && state.csv !== null
      ? { kind: "parsed-mapped", csv: state.csv, progress: state.progress }
      : state;
  }

  if (state.kind === "parsed-mapped") {
    return complete ? state : { kind: "parsed-unmapped", csv: state.csv, progress: state.progress };
  }

  if (state.kind === "partial-failure") {
    return state.csv === null ? state : { ...state, mapped: complete };
  }

  return state;
}

function startImport<TCsv>(state: CsvImportState<TCsv>): CsvImportState<TCsv> {
  if (state.kind === "parsed-mapped") {
    return {
      kind: "importing",
      csv: state.csv,
      progress: freshProgress(state.progress.total),
      failedRows: EMPTY_FAILURES,
    };
  }

  if (state.kind === "partial-failure" && state.mapped && state.csv !== null) {
    return {
      kind: "importing",
      csv: state.csv,
      progress: freshProgress(state.progress.total),
      failedRows: EMPTY_FAILURES,
    };
  }

  return state;
}

/**
 * Pure state reducer for the CSV import workflow.
 * Ignores stale parse completions whose `request` ID does not match the active request, and blocks closing or re-selecting files while importing.
 */
export function csvImportReducer<TCsv>(
  state: CsvImportState<TCsv>,
  event: CsvImportEvent<TCsv>,
): CsvImportState<TCsv> {
  switch (event.type) {
    case "opened":
      return state.kind === "closed"
        ? { kind: "parsed-unmapped", csv: null, progress: EMPTY_PROGRESS }
        : state;

    case "closed":
      return state.kind === "importing" ? state : { kind: "closed" };

    case "file-selected":
      return state.kind === "importing" ? state : { kind: "parsing", request: event.request };

    case "parse-succeeded": {
      if (state.kind !== "parsing" || state.request !== event.request) return state;

      const progress = freshProgress(event.total);

      return event.mapped
        ? { kind: "parsed-mapped", csv: event.csv, progress }
        : { kind: "parsed-unmapped", csv: event.csv, progress };
    }

    case "parse-failed":
      if (state.kind !== "parsing" || state.request !== event.request) return state;

      return { kind: "parsed-unmapped", csv: null, progress: EMPTY_PROGRESS };

    case "mapping-changed":
      return changeMapping(state, event.complete);

    case "import-started":
      return startImport(state);

    case "batch-imported":
      if (state.kind !== "importing") return state;

      return {
        kind: "importing",
        csv: state.csv,
        progress: {
          total: state.progress.total,
          processed: state.progress.processed + event.batchSize,
          imported: state.progress.imported + event.result.imported,
        },
        failedRows: [...state.failedRows, ...event.result.failed],
      };

    case "import-succeeded":
      if (state.kind !== "importing") return state;

      return event.close ? { kind: "closed" } : { kind: "success", progress: state.progress };

    case "import-partial":
      if (state.kind !== "importing") return state;

      return {
        kind: "partial-failure",
        csv: state.csv,
        progress: state.progress,
        failedRows: state.failedRows,
        mapped: true,
      };

    case "import-aborted":
      if (state.kind !== "importing") return state;

      return {
        kind: "partial-failure",
        csv: event.imported > 0 ? null : state.csv,
        progress: state.progress,
        failedRows: state.failedRows,
        mapped: event.imported === 0,
      };
    default:
      return casesHandled(event);
  }
}

/** Project a `CsvImportState` into the UI-facing `CsvImportView` flags, parsed CSV, progress, and failed rows. */
export function csvImportView<TCsv>(state: CsvImportState<TCsv>): CsvImportView<TCsv> {
  return {
    open: state.kind !== "closed",
    csv: "csv" in state ? state.csv : null,
    failedRows: "failedRows" in state ? state.failedRows : EMPTY_FAILURES,
    progress: "progress" in state ? state.progress : EMPTY_PROGRESS,
    importing: state.kind === "importing",
    mapped: state.kind === "parsed-mapped" || (state.kind === "partial-failure" && state.mapped),
  };
}
