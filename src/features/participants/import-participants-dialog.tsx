import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { FileImportIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { normalizeCsvHeader, parseCsvFile, type ParsedCsv } from "@/lib/csv";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CsvImportProgressBar } from "@/components/csv-import/csv-import-progress";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { useCsvImport } from "@/components/csv-import/use-csv-import";
import type { AnswerValue, ParticipantField } from "@/features/participants/participant-types";

const IMPORT_BATCH_SIZE = 50;

type MappingState = Record<string, string>;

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

function autoMappings(headers: string[], fields: ParticipantField[]) {
  const normalized = headers.map(normalizeCsvHeader);

  function findHeader(candidates: string[]) {
    const index = normalized.findIndex((header) => candidates.includes(header));

    return index === -1 ? "" : String(index);
  }

  const mappings: MappingState = {};

  mappings.name = findHeader(["name", "fullname", "attendeename", "participantname"]);
  mappings.email = findHeader(["email", "emailaddress", "attendeeemail", "participantemail"]);

  for (const field of fields) {
    mappings[targetForField(field)] = findHeader([
      normalizeCsvHeader(field.label),
      normalizeCsvHeader(field.key),
    ]);
  }

  return mappings;
}

function mappingComplete(mappings: MappingState, fields: ParticipantField[]) {
  if (!mappings.name || !mappings.email) return false;

  return fields.every((field) => !field.required || Boolean(mappings[targetForField(field)]));
}

function buildRows(csv: ParsedCsv, mappings: MappingState, fields: ParticipantField[]) {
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

function describeImportedParticipants(count: number) {
  return `${count} participant(s)`;
}

export function ImportParticipantsDialog({
  eventId,
  fields,
}: {
  eventId: Id<"events">;
  fields: ParticipantField[];
}) {
  const importBatch = useMutation(api.registrations.importBatch);
  const [mappings, setMappings] = useState<MappingState>({});
  const [sendConfirmationEmails, setSendConfirmationEmails] = useState(false);

  const activeFields = useMemo(
    () => fields.filter((field) => field.archivedAt === undefined),
    [fields],
  );

  const { open, csv, failedRows, progress, importing, handleFile, handleImport, handleOpenChange } =
    useCsvImport({
      parse: parseCsvFile,
      buildRows: (parsed) => buildRows(parsed, mappings, activeFields),
      runBatch: (rows) => importBatch({ eventId, rows, sendConfirmationEmails }),
      batchSize: IMPORT_BATCH_SIZE,
      describeImported: describeImportedParticipants,
      importErrorFallback: "Could not import CSV",
      onParsed: (parsed) => setMappings(autoMappings(parsed.headers, activeFields)),
      onClear: () => {
        setMappings({});
        setSendConfirmationEmails(false);
      },
    });

  const canImport = Boolean(csv && csv.rows.length > 0 && mappingComplete(mappings, activeFields));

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
                  onCheckedChange={(checked) => setSendConfirmationEmails(checked)}
                />
                <Label htmlFor="send-confirmation-emails" className="font-normal">
                  Send registration and ticket emails to imported participants
                </Label>
              </Row>
            </Stack>
          ) : null}

          {progress.total > 0 ? (
            <CsvImportProgressBar progress={progress} failedCount={failedRows.length} />
          ) : null}

          {failedRows.length > 0 ? (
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
                  {failedRows.map((failure) => (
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
  const options = [
    { key: "skip", label: "Do not import", value: "" },
    ...headers.map((header, index) => ({
      key: `${header}-${index}`,
      label: header || `Column ${index + 1}`,
      value: String(index),
    })),
  ];

  return (
    <div className="grid gap-2 border-b p-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,1.25fr)] sm:items-center">
      <Label htmlFor={id} className="text-sm">
        <span className="font-medium">{label}</span>
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <Select
        items={options}
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(next ?? "")}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start">
          {options.map((option) => (
            <SelectItem key={option.key} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
