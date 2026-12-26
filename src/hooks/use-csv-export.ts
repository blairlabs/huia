import { Result } from "effect";
import { useState } from "react";
import { fetchExportBatches, fetchExportPages } from "@/lib/export-fetch";
import type { ExportPageFetcher } from "@/lib/export-fetch";
import { runClientEffect } from "@/lib/run-client-effect";
import { CSV_LINE_ENDING, downloadCsv } from "@/lib/csv";
import { toastError } from "@/lib/toast";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";

const EXPORT_PAGE_SIZE = 500;

type CsvExportOptions<TRow, TId> = {
  fetchPage: ExportPageFetcher<TRow>;
  fetchSelected?: (ids: TId[]) => Promise<TRow[]>;
  buildCsv: (rows: TRow[], options: { includeHeader: boolean }) => string;
  filename: string;
  errorMessages: { all: string; selected: string };
};

type CsvExportTask = { kind: "exporting-all" } | { kind: "exporting-selected" };

/** Coordinates mutually exclusive paginated full CSV exports and chunked selected-row downloads; `exportSelected` no-ops when `fetchSelected` is omitted or `ids` is empty, and failures trigger error toasts. */
export function useCsvExport<TRow, TId>({
  fetchPage,
  fetchSelected,
  buildCsv,
  filename,
  errorMessages,
}: CsvExportOptions<TRow, TId>) {
  const { state, run } = useExclusiveTask<CsvExportTask>();
  const [exportedAllCount, setExportedAllCount] = useState(0);

  async function exportAll() {
    await run({ kind: "exporting-all" }, async () => {
      setExportedAllCount(0);
      const csvChunks: string[] = [];

      try {
        const exported = await runClientEffect(
          fetchExportPages(fetchPage, EXPORT_PAGE_SIZE, (page) => {
            const csvChunk = buildCsv(page, { includeHeader: csvChunks.length === 0 });

            if (csvChunk) csvChunks.push(csvChunk);
            setExportedAllCount((count) => count + page.length);
          }),
        );

        if (Result.isFailure(exported)) {
          toastError(exported.failure.cause, errorMessages.all);

          return;
        }

        if (csvChunks.length === 0) csvChunks.push(buildCsv([], { includeHeader: true }));
        downloadCsv(csvChunks.join(CSV_LINE_ENDING), filename);
      } catch (cause) {
        toastError(cause, errorMessages.all);
      } finally {
        setExportedAllCount(0);
      }
    });
  }

  async function exportSelected(ids: TId[]) {
    if (!fetchSelected || ids.length === 0) return;

    await run({ kind: "exporting-selected" }, async () => {
      try {
        const rows = await runClientEffect(
          fetchExportBatches(ids, EXPORT_PAGE_SIZE, fetchSelected),
        );

        if (Result.isFailure(rows)) toastError(rows.failure.cause, errorMessages.selected);
        else downloadCsv(buildCsv(rows.success, { includeHeader: true }), filename);
      } catch (cause) {
        toastError(cause, errorMessages.selected);
      }
    });
  }

  return {
    exportingAll: state.kind === "exporting-all",
    exportedAllCount,
    exportingSelected: state.kind === "exporting-selected",
    exportAll,
    exportSelected,
  };
}
