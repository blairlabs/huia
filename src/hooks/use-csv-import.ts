import { useRef, useState } from "react";
import { toast } from "sonner";
import { chunk } from "@/lib/chunk";
import { getUserErrorMessage } from "@/lib/errors";

/** One row the import mutation rejected, with the reason shown in the dialog. */
export type CsvImportFailure = {
  rowNumber: number;
  email: string;
  reason: string;
};

/** Batch counts for the progress bar. `processed` includes imported and failed rows. */
export type CsvImportProgress = {
  total: number;
  processed: number;
  imported: number;
};

/** What one import mutation call reports back. */
export type CsvImportBatchResult = {
  imported: number;
  failed: CsvImportFailure[];
};

type CsvImportOptions<TCsv, TRow> = {
  /** Read the chosen file into the dialog's own CSV shape. */
  parse: (file: File) => Promise<TCsv>;
  /** Build mutation rows from the parsed CSV. The caller owns column mapping. */
  buildRows: (csv: TCsv) => TRow[];
  /** Send one batch to the import mutation. */
  runBatch: (rows: TRow[]) => Promise<CsvImportBatchResult>;
  /** Maximum rows per mutation call. */
  batchSize: number;
  /** Wording for a count, such as "3 participant(s)" or "1 waitlist entry". */
  describeImported: (count: number) => string;
  /** Toast fallback when the mutation fails without a readable message. */
  importErrorFallback: string;
  /** Close the dialog after every row imports. Partial failures keep it open. */
  closeOnSuccess?: boolean;
  /** Caller state to seed from a newly parsed CSV, such as column mappings. */
  onParsed?: (csv: TCsv) => void;
  /** Caller state to drop when the loaded CSV clears, such as column mappings. */
  onClear?: () => void;
};

const EMPTY_PROGRESS: CsvImportProgress = { total: 0, processed: 0, imported: 0 };

function partialImportMessage(
  imported: number,
  failed: number,
  describeImported: (count: number) => string,
) {
  if (imported === 0 && failed === 0) return "No rows were imported before the error.";

  return `Before the error, imported ${describeImported(imported)} and failed ${failed} row(s).`;
}

/**
 * Shared state for the CSV import dialogs: the stale-parse guard, the
 * do-not-close-mid-import guard, batching, progress, and partial-failure
 * reporting. Callers own parsing, column mapping, row building, and batching
 * hooks because those differ per import.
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
  const parseRequestRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState<TCsv | null>(null);
  const [failedRows, setFailedRows] = useState<CsvImportFailure[]>([]);
  const [progress, setProgress] = useState<CsvImportProgress>(EMPTY_PROGRESS);
  const [importing, setImporting] = useState(false);

  function clearCsv() {
    parseRequestRef.current += 1;
    setCsv(null);
    onClear?.();
  }

  function resetImport() {
    clearCsv();
    setFailedRows([]);
    setProgress(EMPTY_PROGRESS);
  }

  async function handleFile(file: File | undefined) {
    if (!file || importing) return;
    clearCsv();
    setFailedRows([]);
    setProgress(EMPTY_PROGRESS);
    const parseRequest = parseRequestRef.current + 1;
    parseRequestRef.current = parseRequest;

    try {
      const parsed = await parse(file);

      if (parseRequestRef.current !== parseRequest) return;
      setCsv(parsed);
      onParsed?.(parsed);
      // Row count comes from buildRows so the bar knows the total before import.
      setProgress({ total: buildRows(parsed).length, processed: 0, imported: 0 });
    } catch (err) {
      if (parseRequestRef.current !== parseRequest) return;
      toast.error(getUserErrorMessage(err, "Could not read CSV"));
      resetImport();
    }
  }

  async function handleImport() {
    if (!csv || importing) return;
    const rows = buildRows(csv);
    let importedCount = 0;
    let failedCount = 0;
    const failures: CsvImportFailure[] = [];
    setImporting(true);
    setFailedRows([]);
    setProgress({ total: rows.length, processed: 0, imported: 0 });

    try {
      for (const batch of chunk(rows, batchSize)) {
        const result = await runBatch(batch);
        importedCount += result.imported;
        failedCount += result.failed.length;
        failures.push(...result.failed);
        setFailedRows([...failures]);
        setProgress((current) => ({
          total: rows.length,
          processed: current.processed + batch.length,
          imported: current.imported + result.imported,
        }));
      }

      if (importedCount === 0) {
        toast.warning("No rows were imported");
      } else if (failedCount > 0) {
        toast.warning(`Imported ${describeImported(importedCount)}; ${failedCount} row(s) failed`);
      } else {
        toast.success(`Imported ${describeImported(importedCount)}`);

        if (closeOnSuccess) {
          setOpen(false);
          resetImport();
        } else {
          clearCsv();
        }
      }
    } catch (err) {
      toast.error(
        `${getUserErrorMessage(err, importErrorFallback)} ${partialImportMessage(
          importedCount,
          failedCount,
          describeImported,
        )}`,
      );

      if (importedCount > 0) clearCsv();
    } finally {
      setImporting(false);
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    if (importing && !nextOpen) return;
    setOpen(nextOpen);

    if (!nextOpen) resetImport();
  }

  return {
    open,
    csv,
    failedRows,
    progress,
    importing,
    handleFile,
    handleImport,
    handleOpenChange,
  };
}
