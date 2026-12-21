import { useConvex } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { Effect, Result } from "effect";
import { withAuditOperation } from "@/lib/audit-operation";
import { runClientEffect } from "@/lib/run-client-effect";
import { useReducer, useRef } from "react";
import { toast } from "@/lib/toast";
import { chunk } from "@/lib/chunk";
import { getUserErrorMessage } from "@/lib/errors";
import { reportUnexpectedError } from "@/lib/error-tracking";
import {
  initialCsvImportState,
  csvImportReducer,
  csvImportView,
} from "@/components/csv-import/csv-import-state";
import type { CsvImportBatchResult } from "@/components/csv-import/csv-import-state";
import { readCsvFile } from "@/components/csv-import/csv-file-read";
import type { CsvImportError } from "@/components/csv-import/csv-file-read";
import { casesHandled } from "@/shared/defects";

type CsvImportOptions<TCsv, TRow> = {
  parse: (file: File) => Promise<Result.Result<TCsv, CsvImportError>>;
  buildRows: (csv: TCsv) => TRow[];
  runBatch: (rows: TRow[], auditBatchId: Id<"auditLogOperations">) => Promise<CsvImportBatchResult>;
  batchSize: number;
  describeImported: (count: number) => string;
  importErrorFallback: string;
  closeOnSuccess?: boolean;
  onParsed?: (csv: TCsv) => Result.Result<boolean, CsvImportError>;
  onClear?: () => void;
};

function partialImportMessage(
  imported: number,
  failed: number,
  describeImported: (count: number) => string,
) {
  if (imported === 0 && failed === 0)
    return "No rows were imported before the error. Import the file again.";

  return `Before the error, imported ${describeImported(imported)} and failed ${failed} row(s). Check which rows were imported before you import the file again.`;
}

/**
 * State and handlers for a modal CSV import flow: parses selected files while discarding stale parses,
 * tracks mapping completeness, runs chunked batches inside `withAuditOperation`, and reports success, partial-failure, or abort toasts.
 */
export function useCsvImport<TCsv, TRow>({
  parse,
  buildRows,
  runBatch,
  batchSize,
  describeImported,
  importErrorFallback,
  closeOnSuccess = false,
  onParsed,
  onClear,
}: CsvImportOptions<TCsv, TRow>) {
  const convex = useConvex();
  const requestRef = useRef(0);

  const [state, dispatch] = useReducer(csvImportReducer<TCsv>, initialCsvImportState<TCsv>());

  const view = csvImportView(state);

  function cancelPendingParse() {
    requestRef.current += 1;
  }

  function handleMappingChange(complete: boolean) {
    dispatch({ type: "mapping-changed", complete });
  }

  async function handleFile(file: File | undefined) {
    if (!file || view.importing) return;

    requestRef.current += 1;
    const request = requestRef.current;
    dispatch({ type: "file-selected", request });

    try {
      const outcome = await readCsvFile(file, {
        parse,
        buildRows,
        onParsed,
        isCurrent: () => requestRef.current === request,
      });

      if (outcome === undefined) return;

      switch (outcome.kind) {
        case "failed":
          toast.error(outcome.message);
          dispatch({ type: "parse-failed", request });
          onClear?.();

          return;
        case "parsed":
          dispatch({
            type: "parse-succeeded",
            request,
            csv: outcome.csv,
            total: outcome.total,
            mapped: outcome.mapped,
          });

          return;
        default:
          return casesHandled(outcome);
      }
    } catch (cause) {
      if (requestRef.current !== request) return;

      reportUnexpectedError(cause);
      toast.error("Could not read CSV. Choose the file again.");
      dispatch({ type: "parse-failed", request });
      onClear?.();
    }
  }

  async function handleImport() {
    if (!view.csv || !view.mapped || view.importing) return;

    const rows = buildRows(view.csv);
    let importedCount = 0;
    let failedCount = 0;
    dispatch({ type: "import-started" });

    function abortImport(cause: unknown) {
      reportUnexpectedError(cause);
      toast.error(
        `${getUserErrorMessage(cause, importErrorFallback)} ${partialImportMessage(
          importedCount,
          failedCount,
          describeImported,
        )}`,
      );
      dispatch({ type: "import-aborted", imported: importedCount });

      if (importedCount > 0) {
        cancelPendingParse();
        onClear?.();
      }
    }

    try {
      const batches = chunk(rows, batchSize);

      if (batches.length > 0) {
        const imported = await runClientEffect(
          withAuditOperation(
            convex,
            (auditBatchId) =>
              Effect.gen(function* () {
                for (const batch of batches) {
                  const result = yield* Effect.promise(() => runBatch(batch, auditBatchId));
                  importedCount += result.imported;
                  failedCount += result.failed.length;
                  dispatch({ type: "batch-imported", batchSize: batch.length, result });
                }
              }),
            batches.length,
          ),
        );

        if (Result.isFailure(imported)) {
          abortImport(imported.failure.cause);

          return;
        }
      }

      if (importedCount === 0) {
        toast.warning(
          failedCount > 0
            ? "No rows were imported. Review the failed rows in the dialog."
            : "The file has no rows to import. Choose a CSV with at least one row.",
        );
        dispatch({ type: "import-partial" });
      } else if (failedCount > 0) {
        toast.warning(
          `Imported ${describeImported(importedCount)}; ${failedCount} row(s) failed. Review the failed rows in the dialog.`,
        );
        dispatch({ type: "import-partial" });
      } else {
        toast.success(`Imported ${describeImported(importedCount)}`);
        dispatch({ type: "import-succeeded", close: closeOnSuccess });
        cancelPendingParse();
        onClear?.();
      }
    } catch (cause) {
      abortImport(cause);
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    if (view.importing && !nextOpen) return;

    if (nextOpen) {
      dispatch({ type: "opened" });

      return;
    }

    cancelPendingParse();
    dispatch({ type: "closed" });
    onClear?.();
  }

  return {
    open: view.open,
    csv: view.csv,
    failedRows: view.failedRows,
    progress: view.progress,
    importing: view.importing,
    mapped: view.mapped,
    handleFile,
    handleImport,
    handleMappingChange,
    handleOpenChange,
  };
}
