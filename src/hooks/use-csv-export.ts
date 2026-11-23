import { useConvex } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { withAuditOperation } from "@/lib/audit-operation";
import type { PaginationOptions, PaginationResult } from "convex/server";
import { useState } from "react";
import { fetchInChunks } from "@/lib/chunk";
import { downloadCsv } from "@/lib/csv";
import { toastError } from "@/lib/toast";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";

const EXPORT_PAGE_SIZE = 100;

type CsvExportOptions<TRow, TId> = {
  fetchPage: (
    paginationOpts: Pick<PaginationOptions, "numItems" | "cursor">,
    exportId: Id<"auditLogOperations">,
  ) => Promise<PaginationResult<TRow>>;
  fetchSelected?: (ids: TId[], exportId: Id<"auditLogOperations">) => Promise<TRow[]>;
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
  const convex = useConvex();
  const { state, run } = useExclusiveTask<CsvExportTask>();
  const [exportedAllCount, setExportedAllCount] = useState(0);

  async function exportAll() {
    await run({ kind: "exporting-all" }, async () => {
      setExportedAllCount(0);

      try {
        const csvChunks: string[] = [];
        let cursor: string | null = null;
        let isDone = false;

        await withAuditOperation(convex, async (exportId) => {
          while (!isDone) {
            const result = await fetchPage({ numItems: EXPORT_PAGE_SIZE, cursor }, exportId);

            const csvChunk = buildCsv(result.page, { includeHeader: csvChunks.length === 0 });

            if (csvChunk) csvChunks.push(csvChunk);
            setExportedAllCount((count) => count + result.page.length);
            cursor = result.continueCursor;
            isDone = result.isDone;
          }
        });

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
    if (!fetchSelected || ids.length === 0) return;

    await run({ kind: "exporting-selected" }, async () => {
      try {
        const rows = await withAuditOperation(
          convex,
          async (exportId) =>
            await fetchInChunks(ids, EXPORT_PAGE_SIZE, (batch) => fetchSelected(batch, exportId)),
          Math.ceil(ids.length / EXPORT_PAGE_SIZE),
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
