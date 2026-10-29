import { useState } from "react";
import { downloadCsv } from "@/lib/csv";
import { toastError } from "@/lib/toast";

const EXPORT_PAGE_SIZE = 500;

type CsvExportPage<TRow> = {
  page: TRow[];
  continueCursor: string;
  isDone: boolean;
};

type CsvPaginationOptions = {
  numItems: number;
  cursor: string | null;
};

type CsvExportOptions<TRow, TId> = {
  fetchPage: (paginationOpts: CsvPaginationOptions) => Promise<CsvExportPage<TRow>>;
  fetchSelected: (ids: TId[]) => Promise<TRow[]>;
  buildCsv: (rows: TRow[], options: { includeHeader: boolean }) => string;
  filename: string;
  errorMessages: { all: string; selected: string };
};

export function useCsvExport<TRow, TId>({
  fetchPage,
  fetchSelected,
  buildCsv,
  filename,
  errorMessages,
}: CsvExportOptions<TRow, TId>) {
  const [exportingAll, setExportingAll] = useState(false);
  const [exportedAllCount, setExportedAllCount] = useState(0);
  const [exportingSelected, setExportingSelected] = useState(false);

  async function exportAll() {
    setExportingAll(true);
    setExportedAllCount(0);

    try {
      const csvChunks: string[] = [];
      let cursor: string | null = null;
      let isDone = false;

      while (!isDone) {
        const result = await fetchPage({ numItems: EXPORT_PAGE_SIZE, cursor });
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
      setExportingAll(false);
      setExportedAllCount(0);
    }
  }

  async function exportSelected(ids: TId[]) {
    setExportingSelected(true);

    try {
      const rows = await fetchSelected(ids);
      downloadCsv(buildCsv(rows, { includeHeader: true }), filename);
    } catch (err) {
      toastError(err, errorMessages.selected);
    } finally {
      setExportingSelected(false);
    }
  }

  return { exportingAll, exportedAllCount, exportingSelected, exportAll, exportSelected };
}
