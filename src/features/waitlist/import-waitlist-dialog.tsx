import { PendingLabel } from "@/components/pending-label";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { CsvFileInput } from "@/components/csv-import/csv-file-input";
import { CsvImportProgressBar } from "@/components/csv-import/csv-import-progress";
import { CsvImportTrigger } from "@/components/csv-import/csv-import-trigger";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Label } from "@/components/ui/label";
import { useCsvImport } from "@/components/csv-import/use-csv-import";
import { normalizeCsvHeader, parseCsvFile } from "@/lib/csv";

const IMPORT_BATCH_SIZE = 100;

type CsvRow = { rowNumber: number; name: string; email: string };

type CsvData = {
  filename: string;
  rows: CsvRow[];
};

async function parseWaitlistCsv(file: File): Promise<CsvData> {
  const parsed = await parseCsvFile(file);
  const headers = parsed.headers.map(normalizeCsvHeader);

  const nameIndex = headers.findIndex((header) =>
    ["name", "fullname", "waitlistname"].includes(header),
  );

  const emailIndex = headers.findIndex((header) =>
    ["email", "emailaddress", "waitlistemail"].includes(header),
  );

  if (nameIndex === -1 || emailIndex === -1) {
    throw new Error("CSV must include Name and Email columns");
  }

  return {
    filename: parsed.filename,
    rows: parsed.rows
      .map((row, index) => ({
        rowNumber: index + 2,
        name: row[nameIndex] ?? "",
        email: row[emailIndex] ?? "",
      }))
      .filter((row) => row.name.trim() || row.email.trim()),
  };
}

function describeImportedWaitlist(count: number) {
  return `${count} waitlist entr${count === 1 ? "y" : "ies"}`;
}

export function ImportWaitlistDialog({ eventId }: { eventId: Id<"events"> }) {
  const importBatch = useMutation(api.waitlist.importBatch);

  const { open, csv, failedRows, progress, importing, handleFile, handleImport, handleOpenChange } =
    useCsvImport({
      parse: parseWaitlistCsv,
      buildRows: (data) => data.rows,
      runBatch: (rows) => importBatch({ eventId, rows }),
      batchSize: IMPORT_BATCH_SIZE,
      describeImported: describeImportedWaitlist,
      importErrorFallback: "Could not import waitlist",
      closeOnSuccess: true,
    });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <CsvImportTrigger />
      <DialogPopup showCloseButton={!importing}>
        <DialogHeader>
          <DialogTitle>Import waitlist CSV</DialogTitle>
          <DialogDescription>Upload a CSV with Name and Email columns.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Stack gap={4}>
            <Stack gap={2}>
              <Label htmlFor="waitlist-csv">CSV file</Label>
              <CsvFileInput
                id="waitlist-csv"
                disabled={importing}
                onFile={(file) => void handleFile(file)}
              />
              {csv ? (
                <Text variant="caption">
                  {csv.filename} · <span className="tabular-nums">{csv.rows.length}</span> row(s)
                </Text>
              ) : null}
            </Stack>
            {progress.total > 0 ? (
              <CsvImportProgressBar progress={progress} failedCount={failedRows.length} />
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
        </DialogPanel>
        <DialogFooter>
          {importing ? null : <DialogClose render={<Button variant="ghost" />}>Close</DialogClose>}
          <Button onClick={() => void handleImport()} disabled={!csv || importing}>
            <PendingLabel pending={importing} label="Import CSV" pendingLabel="Importing…" />
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
