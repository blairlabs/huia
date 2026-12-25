import type { ConvexReactClient } from "convex/react";
import { Data, Effect, Result } from "effect";
import type { Id } from "@/convex/_generated/dataModel";
import type {
  CsvImportBatchResult,
  CsvImportEvent,
} from "@/components/csv-import/csv-import-state";
import { withAuditOperation } from "@/lib/audit-operation";
import { chunk } from "@/lib/chunk";
import { tryConvexCall } from "@/lib/convex-refusal";
import { getUserErrorMessage } from "@/lib/errors";
import { runClientEffect } from "@/lib/run-client-effect";
import { toast } from "@/lib/toast";

/** Convex refused an import batch with a user-facing reason, such as a revoked membership. */
class CsvImportBatchRefused extends Data.TaggedError("CsvImportBatchRefused")<{
  readonly operation: "runCsvImport";
  readonly cause: unknown;
}> {}

/** How a CSV import sends its rows and words its toasts. */
export type CsvImportRunOptions<TRow> = {
  runBatch: (rows: TRow[], auditBatchId: Id<"auditLogOperations">) => Promise<CsvImportBatchResult>;
  batchSize: number;
  describeImported: (count: number) => string;
  importErrorFallback: string;
  closeOnSuccess?: boolean;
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
 * Imports `rows` in batches inside one audit operation, dispatching progress and the final state and
 * showing the outcome as a toast. The first batch that rejects aborts the import: a refusal from
 * Convex is only shown, and any other rejection is also reported once, by `runClientEffect`. Calls
 * `clearFile` after a full import, or an aborted one that had already imported rows.
 */
export async function runCsvImport<TRow>(
  convex: ConvexReactClient,
  rows: TRow[],
  {
    runBatch,
    batchSize,
    describeImported,
    importErrorFallback,
    closeOnSuccess = false,
    dispatch,
    clearFile,
    report,
  }: CsvImportRunOptions<TRow> & {
    dispatch: (event: CsvImportEvent<never>) => void;
    clearFile: () => void;
    report?: (cause: unknown) => void;
  },
): Promise<void> {
  let importedCount = 0;
  let failedCount = 0;
  dispatch({ type: "import-started" });

  function abortImport(cause: unknown) {
    toast.error(
      `${getUserErrorMessage(cause, importErrorFallback)} ${partialImportMessage(
        importedCount,
        failedCount,
        describeImported,
      )}`,
    );
    dispatch({ type: "import-aborted", imported: importedCount });

    if (importedCount > 0) clearFile();
  }

  const importBatches = Effect.suspend(() => {
    const batches = chunk(rows, batchSize);

    if (batches.length === 0) return Effect.void;

    return withAuditOperation(
      convex,
      (auditBatchId) =>
        Effect.gen(function* () {
          for (const batch of batches) {
            const result = yield* tryConvexCall(
              () => runBatch(batch, auditBatchId),
              (cause) => new CsvImportBatchRefused({ operation: "runCsvImport", cause }),
            );

            importedCount += result.imported;
            failedCount += result.failed.length;
            dispatch({ type: "batch-imported", batchSize: batch.length, result });
          }
        }),
      batches.length,
    );
  });

  try {
    const imported = await runClientEffect(importBatches, report);

    if (Result.isFailure(imported)) {
      abortImport(imported.failure.cause);

      return;
    }
  } catch (cause) {
    abortImport(cause);

    return;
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
    clearFile();
  }
}
