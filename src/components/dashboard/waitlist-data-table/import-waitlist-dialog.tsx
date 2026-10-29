import { useMutation } from "convex/react";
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
import { CsvImportProgressBar } from "@/components/csv-import/csv-import-progress";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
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
            type="file"
            accept=".csv,text/csv"
            disabled={importing}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void handleFile(file);
            }}
          />
          {csv ? (
            <Text variant="muted">
              {csv.filename}: {csv.rows.length} row(s) ready to import.
            </Text>
          ) : null}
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
        <DialogFooter showCloseButton={!importing}>
          <Button onClick={() => void handleImport()} disabled={!csv || importing}>
            {importing ? "Importing…" : "Import CSV"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
