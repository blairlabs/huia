import type { PaginationOptions, PaginationResult } from "convex/server";
import { useState } from "react";
import { fetchInChunks } from "@/lib/chunk";
import { downloadCsv } from "@/lib/csv";
import { toastError } from "@/lib/toast";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";

const EXPORT_PAGE_SIZE = 500;

type CsvExportOptions<TRow, TId> = {
  fetchPage: (
    paginationOpts: Pick<PaginationOptions, "numItems" | "cursor">,
    exportId: string,
    startedAt: number,
  ) => Promise<PaginationResult<TRow>>;
  fetchSelected?: (ids: TId[], exportId: string) => Promise<TRow[]>;
  buildCsv: (rows: TRow[], options: { includeHeader: boolean }) => string;
  filename: string;
  errorMessages: { all: string; selected: string };
};

type CsvExportTask = { kind: "exporting-all" } | { kind: "exporting-selected" };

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

      try {
        const csvChunks: string[] = [];
        let cursor: string | null = null;
        let isDone = false;

        const exportId = crypto.randomUUID();
        const startedAt = Date.now();

        while (!isDone) {
          const result = await fetchPage(
            { numItems: EXPORT_PAGE_SIZE, cursor },
            exportId,
            startedAt,
          );

          const csvChunk = buildCsv(result.page, { includeHeader: csvChunks.length === 0 });

          if (csvChunk) csvChunks.push(csvChunk);
          setExportedAllCount((count) => count + result.page.length);
          cursor = result.continueCursor;
          isDone = result.isDone;
        }

        if (csvChunks.length === 0) csvChunks.push(buildCsv([], { includeHeader: true }));
        downloadCsv(csvChunks.join("\n"), filename);
      } catch (err) {
        toastError(err, errorMessages.all);
      } finally {
        setExportedAllCount(0);
      }
    });
  }

  async function exportSelected(ids: TId[]) {
    if (!fetchSelected) return;

    await run({ kind: "exporting-selected" }, async () => {
      try {
        const exportId = crypto.randomUUID();

        const rows = await fetchInChunks(ids, EXPORT_PAGE_SIZE, (batch) =>
          fetchSelected(batch, exportId),
        );

        downloadCsv(buildCsv(rows, { includeHeader: true }), filename);
      } catch (err) {
        toastError(err, errorMessages.selected);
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
