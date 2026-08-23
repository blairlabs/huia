import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import Papa from "papaparse";
import { HugeiconsIcon } from "@hugeicons/react";
import { FileImportIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { chunk } from "@/lib/chunk";
import { toastError } from "@/lib/toast";

const IMPORT_BATCH_SIZE = 100;

type CsvRow = { rowNumber: number; name: string; email: string };

type CsvData = {
  filename: string;
  rows: CsvRow[];
};

type FailedRow = { rowNumber: number; email: string; reason: string };

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function parseCsvFile(file: File): Promise<CsvData> {
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      skipEmptyLines: "greedy",
      complete: (result) => {
        const [parseError] = result.errors;
        if (parseError) {
          const row = typeof parseError.row === "number" ? ` on row ${parseError.row + 1}` : "";
          reject(new Error(`CSV parse error${row}: ${parseError.message}`));
          return;
        }
        const [rawHeaders, ...rawRows] = result.data;
        const headers = (rawHeaders ?? []).map((header) => normalizeHeader(String(header ?? "")));
        const nameIndex = headers.findIndex((header) =>
          ["name", "fullname", "waitlistname"].includes(header),
        );
        const emailIndex = headers.findIndex((header) =>
          ["email", "emailaddress", "waitlistemail"].includes(header),
        );
        if (nameIndex === -1 || emailIndex === -1) {
          reject(new Error("CSV must include Name and Email columns"));
          return;
        }
        resolve({
          filename: file.name,
          rows: rawRows
            .map((row, index) => ({
              rowNumber: index + 2,
              name: String(row[nameIndex] ?? ""),
              email: String(row[emailIndex] ?? ""),
            }))
            .filter((row) => row.name.trim() || row.email.trim()),
        });
      },
      error: reject,
    });
  });
}

export function ImportWaitlistDialog({ eventId }: { eventId: Id<"events"> }) {
  const importBatch = useMutation(api.waitlist.importBatch);
  const inputRef = useRef<HTMLInputElement>(null);
  const parseRequestRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState<CsvData | null>(null);
  const [failedRows, setFailedRows] = useState<FailedRow[]>([]);
  const [importing, setImporting] = useState(false);

  function resetState() {
    parseRequestRef.current += 1;
    setCsv(null);
    setFailedRows([]);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleOpenChange(nextOpen: boolean) {
    if (importing && !nextOpen) return;
    setOpen(nextOpen);
    if (!nextOpen) resetState();
  }

  async function handleFile(file: File | undefined) {
    if (!file || importing) return;
    const parseRequest = parseRequestRef.current + 1;
    parseRequestRef.current = parseRequest;
    try {
      const parsed = await parseCsvFile(file);
      if (parseRequestRef.current !== parseRequest) return;
      setCsv(parsed);
      setFailedRows([]);
    } catch (err) {
      if (parseRequestRef.current !== parseRequest) return;
      toastError(err, "Could not read CSV");
      setCsv(null);
      setFailedRows([]);
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleImport() {
    if (!csv) return;
    setImporting(true);
    let imported = 0;
    const failed: FailedRow[] = [];
    try {
      for (const batch of chunk(csv.rows, IMPORT_BATCH_SIZE)) {
        const result = await importBatch({ eventId, rows: batch });
        imported += result.imported;
        failed.push(...result.failed);
      }
      setFailedRows(failed);
      if (imported === 0) {
        toast.warning("No rows were imported");
      } else if (failed.length > 0) {
        toast.warning(
          `Imported ${imported} waitlist entr${imported === 1 ? "y" : "ies"}; ${failed.length} row(s) failed`,
        );
      } else {
        toast.success(`Imported ${imported} waitlist entr${imported === 1 ? "y" : "ies"}`);
        resetState();
        setOpen(false);
      }
    } catch (err) {
      toastError(err, "Could not import waitlist");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm">
            <HugeiconsIcon icon={FileImportIcon} size={16} />
            Import
          </Button>
        }
      />
      <DialogContent showCloseButton={!importing}>
        <DialogHeader>
          <DialogTitle>Import waitlist CSV</DialogTitle>
        </DialogHeader>
        <Stack gap={4}>
          <Text variant="muted">Upload a CSV with Name and Email columns.</Text>
          <Input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            disabled={importing}
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          {csv ? (
            <Text variant="muted">
              {csv.filename}: {csv.rows.length} row(s) ready to import.
            </Text>
          ) : null}
          {failedRows.length > 0 ? (
            <Stack gap={1} className="max-h-48 overflow-auto rounded-md border p-3">
              <Text className="text-sm font-medium">
                {failedRows.length} row(s) could not be imported
              </Text>
              {failedRows.map((row) => (
                <Text key={`${row.rowNumber}-${row.email}-${row.reason}`} variant="muted">
                  Row {row.rowNumber}
                  {row.email ? ` (${row.email})` : ""}: {row.reason}
                </Text>
              ))}
            </Stack>
          ) : null}
        </Stack>
        <DialogFooter showCloseButton={!importing}>
          <Button onClick={() => void handleImport()} disabled={!csv || importing}>
            {importing ? "Importing…" : "Import CSV"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
