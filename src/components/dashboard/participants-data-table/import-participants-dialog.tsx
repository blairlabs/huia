import { useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import Papa from "papaparse";
import { HugeiconsIcon } from "@hugeicons/react";
import { FileImportIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { chunk } from "@/lib/chunk";
import { getUserErrorMessage } from "@/lib/errors";
import { toastError } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import type { AnswerValue, ParticipantField } from "./types";

const IMPORT_BATCH_SIZE = 50;

type CsvData = {
  filename: string;
  headers: string[];
  rows: string[][];
};

type MappingState = Record<string, string>;

type FailedImportRow = {
  rowNumber: number;
  email: string;
  reason: string;
};

type ImportProgressState = {
  total: number;
  processed: number;
  imported: number;
  failed: FailedImportRow[];
};

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function targetForField(field: ParticipantField) {
  return `field:${field._id}`;
}

function headerValue(row: string[], indexValue: string | undefined) {
  if (!indexValue) return "";
  const index = Number(indexValue);
  if (!Number.isInteger(index)) return "";
  return row[index] ?? "";
}

function checkboxValue(raw: string): AnswerValue {
  const value = raw.trim().toLowerCase();
  if (["1", "true", "yes", "y", "checked"].includes(value)) return true;
  if (["", "0", "false", "no", "n", "unchecked"].includes(value)) return false;
  return raw.trim();
}

function answerValue(field: ParticipantField, raw: string): AnswerValue {
  if (field.type === "checkbox") return checkboxValue(raw);
  return raw.trim();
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
        const [rawHeaders, ...rows] = result.data;
        const headers = (rawHeaders ?? []).map((header) => String(header ?? "").trim());
        if (headers.length === 0 || headers.every((header) => header === "")) {
          reject(new Error("CSV must include a header row"));
          return;
        }
        resolve({
          filename: file.name,
          headers,
          rows: rows.filter((row) => row.some((cell) => String(cell ?? "").trim() !== "")),
        });
      },
      error: reject,
    });
  });
}

function autoMappings(headers: string[], fields: ParticipantField[]): MappingState {
  const normalized = headers.map(normalizeHeader);

  function findHeader(candidates: string[]) {
    const index = normalized.findIndex((header) => candidates.includes(header));
    return index === -1 ? "" : String(index);
  }

  const mappings: MappingState = {
    name: findHeader(["name", "fullname", "attendeename", "participantname"]),
    email: findHeader(["email", "emailaddress", "attendeeemail", "participantemail"]),
  };

  for (const field of fields) {
    mappings[targetForField(field)] = findHeader([
      normalizeHeader(field.label),
      normalizeHeader(field.key),
    ]);
  }

  return mappings;
}

function mappingComplete(mappings: MappingState, fields: ParticipantField[]) {
  if (!mappings.name || !mappings.email) return false;
  return fields.every((field) => !field.required || Boolean(mappings[targetForField(field)]));
}

function buildRows(csv: CsvData, mappings: MappingState, fields: ParticipantField[]) {
  return csv.rows.map((row, index) => {
    const answers = fields.reduce<Record<string, AnswerValue>>((acc, field) => {
      const mappedHeader = mappings[targetForField(field)];
      if (mappedHeader) {
        acc[field._id] = answerValue(field, headerValue(row, mappedHeader));
      }
      return acc;
    }, {});

    return {
      rowNumber: index + 2,
      attendeeName: headerValue(row, mappings.name),
      attendeeEmail: headerValue(row, mappings.email),
      answers,
    };
  });
}

function countLabel(value: number, total: number) {
  return `${value} / ${total}`;
}

function partialImportMessage(importedCount: number, failedCount: number) {
  if (importedCount === 0 && failedCount === 0) return "No rows were imported before the error.";
  return `Before the error, ${importedCount} participant(s) were imported and ${failedCount} row(s) failed.`;
}

function ImportProgress({ progress }: { progress: ImportProgressState }) {
  const percent =
    progress.total === 0 ? 0 : Math.round((progress.processed / progress.total) * 100);
  return (
    <Progress value={percent}>
      <ProgressLabel>Import progress</ProgressLabel>
      <ProgressValue>
        {countLabel(progress.processed, progress.total)} processed · {progress.imported} imported ·{" "}
        {progress.failed.length} failed
      </ProgressValue>
    </Progress>
  );
}

export function ImportParticipantsDialog({
  eventId,
  fields,
}: {
  eventId: Id<"events">;
  fields: ParticipantField[];
}) {
  const importBatch = useMutation(api.registrations.importBatch);
  const parseRequestRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState<CsvData | null>(null);
  const [mappings, setMappings] = useState<MappingState>({});
  const [sendConfirmationEmails, setSendConfirmationEmails] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<ImportProgressState>({
    total: 0,
    processed: 0,
    imported: 0,
    failed: [],
  });

  const activeFields = useMemo(
    () => fields.filter((field) => field.archivedAt === undefined),
    [fields],
  );
  const canImport = Boolean(csv && csv.rows.length > 0 && mappingComplete(mappings, activeFields));

  function clearLoadedCsv() {
    parseRequestRef.current += 1;
    setCsv(null);
    setMappings({});
    setSendConfirmationEmails(false);
  }

  function resetImportState() {
    clearLoadedCsv();
    setProgress({ total: 0, processed: 0, imported: 0, failed: [] });
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    const parseRequest = parseRequestRef.current + 1;
    parseRequestRef.current = parseRequest;
    setCsv(null);
    setMappings({});
    setProgress({ total: 0, processed: 0, imported: 0, failed: [] });
    try {
      const parsed = await parseCsvFile(file);
      if (parseRequestRef.current !== parseRequest) return;
      setCsv(parsed);
      setMappings(autoMappings(parsed.headers, activeFields));
      setProgress({ total: parsed.rows.length, processed: 0, imported: 0, failed: [] });
    } catch (err) {
      if (parseRequestRef.current !== parseRequest) return;
      toastError(err, "Could not read CSV");
      resetImportState();
    }
  }

  async function handleImport() {
    if (!csv || !canImport) return;
    const rows = buildRows(csv, mappings, activeFields);
    let importedCount = 0;
    let failedCount = 0;
    setImporting(true);
    setProgress({ total: rows.length, processed: 0, imported: 0, failed: [] });

    try {
      for (const batch of chunk(rows, IMPORT_BATCH_SIZE)) {
        const result = await importBatch({
          eventId,
          rows: batch,
          sendConfirmationEmails,
        });
        importedCount += result.imported;
        failedCount += result.failed.length;
        setProgress((current) => ({
          total: rows.length,
          processed: current.processed + batch.length,
          imported: current.imported + result.imported,
          failed: [...current.failed, ...result.failed],
        }));
      }
      if (importedCount === 0) {
        toast.warning("No rows were imported");
      } else if (failedCount > 0) {
        toast.warning(`Imported ${importedCount} participant(s); ${failedCount} row(s) failed`);
      } else {
        toast.success(`Imported ${importedCount} participant(s)`);
      }
      clearLoadedCsv();
    } catch (err) {
      toast.error(
        `${getUserErrorMessage(err, "Could not import CSV")} ${partialImportMessage(
          importedCount,
          failedCount,
        )}`,
      );
      if (importedCount > 0) clearLoadedCsv();
    } finally {
      setImporting(false);
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    if (importing && !nextOpen) return;
    setOpen(nextOpen);
    if (!nextOpen) resetImportState();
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
      <DialogContent className="sm:max-w-3xl" showCloseButton={!importing}>
        <DialogHeader>
          <DialogTitle>Import participants</DialogTitle>
        </DialogHeader>

        <Stack gap={4}>
          <Stack gap={2}>
            <Label htmlFor="participants-csv">CSV file</Label>
            <Input
              id="participants-csv"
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
                {csv.filename} · <span className="tabular-nums">{csv.rows.length}</span> row(s)
              </Text>
            ) : null}
          </Stack>

          {csv ? (
            <Stack gap={3}>
              <Text className="text-sm font-medium">Column mappings</Text>
              <div className="overflow-hidden rounded-md border">
                <MappingSelect
                  id="csv-map-name"
                  label="Name"
                  required
                  headers={csv.headers}
                  value={mappings.name ?? ""}
                  disabled={importing}
                  onChange={(value) => setMappings((current) => ({ ...current, name: value }))}
                />
                <MappingSelect
                  id="csv-map-email"
                  label="Email"
                  required
                  headers={csv.headers}
                  value={mappings.email ?? ""}
                  disabled={importing}
                  onChange={(value) => setMappings((current) => ({ ...current, email: value }))}
                />
                {activeFields.map((field) => (
                  <MappingSelect
                    key={field._id}
                    id={`csv-map-${field._id}`}
                    label={field.label}
                    required={field.required}
                    headers={csv.headers}
                    value={mappings[targetForField(field)] ?? ""}
                    disabled={importing}
                    onChange={(value) =>
                      setMappings((current) => ({ ...current, [targetForField(field)]: value }))
                    }
                  />
                ))}
              </div>
              <Row gap={2}>
                <Checkbox
                  id="send-confirmation-emails"
                  checked={sendConfirmationEmails}
                  disabled={importing}
                  onCheckedChange={(checked) => setSendConfirmationEmails(checked === true)}
                />
                <Label htmlFor="send-confirmation-emails" className="font-normal">
                  Send registration and ticket emails to imported participants
                </Label>
              </Row>
            </Stack>
          ) : null}

          {progress.total > 0 ? <ImportProgress progress={progress} /> : null}

          {progress.failed.length > 0 ? (
            <div className="max-h-60 overflow-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-20">Row</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {progress.failed.map((failure) => (
                    <TableRow key={`${failure.rowNumber}-${failure.reason}`}>
                      <TableCell className="tabular-nums">{failure.rowNumber}</TableCell>
                      <TableCell>{failure.email || "—"}</TableCell>
                      <TableCell>{failure.reason}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </Stack>

        <DialogFooter showCloseButton={!importing}>
          <Button onClick={() => void handleImport()} disabled={!canImport || importing}>
            {importing ? "Importing…" : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MappingSelect({
  id,
  label,
  required,
  headers,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  required?: boolean;
  headers: string[];
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const options = headers.map((header, index) => ({
    key: `${header}-${index}`,
    label: header || `Column ${index + 1}`,
    value: String(index),
  }));

  return (
    <div className="grid gap-2 border-b p-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,1.25fr)] sm:items-center">
      <Label htmlFor={id} className="text-sm">
        <span className="font-medium">{label}</span>
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <NativeSelect
        id={id}
        value={value}
        disabled={disabled}
        className="w-full"
        onChange={(event) => onChange(event.target.value)}
      >
        <NativeSelectOption value="">Do not import</NativeSelectOption>
        {options.map((option) => (
          <NativeSelectOption key={option.key} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}
