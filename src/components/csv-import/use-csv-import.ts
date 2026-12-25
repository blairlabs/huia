import { useConvex } from "convex/react";
import type { Result } from "effect";
import { useReducer, useRef } from "react";
import { toast } from "@/lib/toast";
import { reportUnexpectedError } from "@/lib/error-tracking";
import {
  initialCsvImportState,
  csvImportReducer,
  csvImportView,
} from "@/components/csv-import/csv-import-state";
import { runCsvImport } from "@/components/csv-import/csv-import-run";
import type { CsvImportRunOptions } from "@/components/csv-import/csv-import-run";
import { readCsvFile } from "@/components/csv-import/csv-file-read";
import type { CsvImportError } from "@/components/csv-import/csv-file-read";
import { casesHandled } from "@/shared/defects";

type CsvImportOptions<TCsv, TRow> = CsvImportRunOptions<TRow> & {
  parse: (file: File) => Promise<Result.Result<TCsv, CsvImportError>>;
  buildRows: (csv: TCsv) => TRow[];
  onParsed?: (csv: TCsv) => Result.Result<boolean, CsvImportError>;
  onClear?: () => void;
};

/**
 * State and handlers for a modal CSV import flow: parses selected files while discarding stale parses,
 * tracks mapping completeness, and imports the rows with `runCsvImport`.
 */
export function useCsvImport<TCsv, TRow>({
  parse,
  buildRows,
  onParsed,
  onClear,
  ...runOptions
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

    await runCsvImport(convex, buildRows(view.csv), {
      ...runOptions,
      dispatch,
      clearFile: () => {
        cancelPendingParse();
        onClear?.();
      },
    });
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
    ...view,
    handleFile,
    handleImport,
    handleMappingChange,
    handleOpenChange,
  };
}
