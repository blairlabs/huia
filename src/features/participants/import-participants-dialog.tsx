import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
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
} from "@/components/ui/dialog";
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
import { CsvFileInput } from "@/components/csv-import/csv-file-input";
import { CsvImportProgressBar } from "@/components/csv-import/csv-import-progress";
import { CsvImportTrigger } from "@/components/csv-import/csv-import-trigger";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { useCsvImport } from "@/components/csv-import/use-csv-import";
import type { AnswerValue, ParticipantField } from "@/features/participants/participant-types";
import { REGISTRATION_ID_HEADER } from "@/features/participants/participant-csv";
import { findCountry } from "@/shared/country";
import { FIELD_VALUES_IMPORT_LIMIT } from "@/shared/limits";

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

  if (field.type === "country") return findCountry(raw)?.code ?? raw.trim();

  return raw.trim();
}

function autoMappings(headers: string[], fields: ParticipantField[]) {
  const normalized = headers.map(normalizeCsvHeader);

  function findHeader(candidates: string[]) {
    const index = normalized.findIndex((header) => candidates.includes(header));

    return index === -1 ? "" : String(index);
  }

  const mappings: MappingState = {};

  mappings.registrationId = findHeader([normalizeCsvHeader(REGISTRATION_ID_HEADER)]);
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

function isUpdateMode(mappings: MappingState) {
  return Boolean(mappings.registrationId);
}

function mappingComplete(mappings: MappingState, fields: ParticipantField[]) {
  if (isUpdateMode(mappings)) return fields.some((field) => mappings[targetForField(field)]);

  if (!mappings.name || !mappings.email) return false;

  return fields.every((field) => !field.required || Boolean(mappings[targetForField(field)]));
}

function mappedAnswers(row: string[], mappings: MappingState, fields: ParticipantField[]) {
  return fields.reduce<Record<string, AnswerValue>>((acc, field) => {
    const mappedHeader = mappings[targetForField(field)];

    if (mappedHeader) {
      acc[field._id] = answerValue(field, headerValue(row, mappedHeader));
    }

    return acc;
  }, {});
}

function buildUpdateRows(csv: ParsedCsv, mappings: MappingState, fields: ParticipantField[]) {
  return csv.rows.map((row, index) => ({
    rowNumber: index + 2,
    registrationId: headerValue(row, mappings.registrationId),
    answers: mappedAnswers(row, mappings, fields),
  }));
}

function buildRows(csv: ParsedCsv, mappings: MappingState, fields: ParticipantField[]) {
  return csv.rows.map((row, index) => {
    const answers = mappedAnswers(row, mappings, fields);

    return {
      rowNumber: index + 2,
      attendeeName: headerValue(row, mappings.name),
      attendeeEmail: headerValue(row, mappings.email),
      answers,
    };
  });
}

type ImportRow = ReturnType<typeof buildRows>[number] | ReturnType<typeof buildUpdateRows>[number];

function isUpdateRow(row: ImportRow): row is ReturnType<typeof buildUpdateRows>[number] {
  return "registrationId" in row;
}

function isCreateRow(row: ImportRow): row is ReturnType<typeof buildRows>[number] {
  return "attendeeEmail" in row;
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
  const importFieldValues = useMutation(api.registrations.importFieldValues);
  const [mappings, setMappings] = useState<MappingState>({});
  const [sendConfirmationEmails, setSendConfirmationEmails] = useState(false);

  const activeFields = useMemo(
    () => fields.filter((field) => field.archivedAt === undefined),
    [fields],
  );

  const updateMode = isUpdateMode(mappings);

  const { open, csv, failedRows, progress, importing, handleFile, handleImport, handleOpenChange } =
    useCsvImport({
      parse: parseCsvFile,
      buildRows: (parsed): ImportRow[] =>
        updateMode
          ? buildUpdateRows(parsed, mappings, activeFields)
          : buildRows(parsed, mappings, activeFields),
      runBatch: (rows) =>
        updateMode
          ? importFieldValues({ eventId, rows: rows.filter(isUpdateRow) })
          : importBatch({
              eventId,
              rows: rows.filter(isCreateRow),
              sendConfirmationEmails,
            }),
      batchSize: updateMode ? FIELD_VALUES_IMPORT_LIMIT : IMPORT_BATCH_SIZE,
      describeImported: describeImportedParticipants,
      importErrorFallback: "Could not import CSV",
      onParsed: (parsed) => setMappings(autoMappings(parsed.headers, activeFields)),
      onClear: () => {
        setMappings({});
        setSendConfirmationEmails(false);
      },
    });

  const tooManyUpdates = updateMode && (csv?.rows.length ?? 0) > FIELD_VALUES_IMPORT_LIMIT;

  const canImport = Boolean(
    csv && csv.rows.length > 0 && !tooManyUpdates && mappingComplete(mappings, activeFields),
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <CsvImportTrigger />
      <DialogContent className="sm:max-w-3xl" showCloseButton={!importing}>
        <DialogHeader>
          <DialogTitle>Import participants</DialogTitle>
        </DialogHeader>

        <Stack gap={4}>
          <Stack gap={2}>
            <Label htmlFor="participants-csv">CSV file</Label>
            <CsvFileInput
              id="participants-csv"
              disabled={importing}
              onFile={(file) => void handleFile(file)}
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
                  id="csv-map-registration-id"
                  label={REGISTRATION_ID_HEADER}
                  headers={csv.headers}
                  value={mappings.registrationId ?? ""}
                  disabled={importing}
                  onChange={(value) =>
                    setMappings((current) => ({ ...current, registrationId: value }))
                  }
                />
                {updateMode ? null : (
                  <>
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
                  </>
                )}
                {activeFields.map((field) => (
                  <MappingSelect
                    key={field._id}
                    id={`csv-map-${field._id}`}
                    label={field.label}
                    required={!updateMode && field.required}
                    headers={csv.headers}
                    value={mappings[targetForField(field)] ?? ""}
                    disabled={importing}
                    onChange={(value) =>
                      setMappings((current) => ({ ...current, [targetForField(field)]: value }))
                    }
                  />
                ))}
              </div>
              <Text variant="muted">
                {updateMode
                  ? "Updates the mapped fields on existing participants. Nothing changes unless every row matches a Registration ID."
                  : `Map ${REGISTRATION_ID_HEADER} from a participants export to update existing participants instead.`}
              </Text>
              {tooManyUpdates ? (
                <Text variant="muted" className="text-destructive">
                  You can update at most {FIELD_VALUES_IMPORT_LIMIT} participants at once.
                </Text>
              ) : null}
              {updateMode ? null : (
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
              )}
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
                    <TableHead>{updateMode ? REGISTRATION_ID_HEADER : "Email"}</TableHead>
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
            {importing ? "Importing…" : updateMode ? "Update" : "Import"}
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
