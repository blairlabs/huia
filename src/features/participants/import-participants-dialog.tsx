import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { Result } from "effect";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { parseCsvFile, normalizeCsvHeader } from "@/lib/csv";
import type { ParsedCsv } from "@/lib/csv";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DialogCreateHandle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectPopup,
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
import type { RefObject } from "react";
import { Stack } from "@/components/layout";
import { IconText } from "@/components/icon-text";
import { Text } from "@/components/text";
import { useCsvImport } from "@/components/csv-import/use-csv-import";
import { activeParticipantFieldOptions, optionLabelKey } from "@/shared/participant-fields";
import type { ParticipantField } from "@/features/participants/participant-types";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import { PhoneCountryPicker } from "@/components/ui/phone-input";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { useOrgCountry } from "@/hooks/use-org-country";
import {
  checkParticipantImportLimit,
  ID_IMPORT_LIMIT,
} from "@/features/participants/participant-import";
import { casesHandled } from "@/shared/defects";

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

function checkboxValue(raw: string): ParticipantAnswerInput {
  const value = raw.trim().toLowerCase();

  if (["1", "true", "yes", "y", "checked"].includes(value)) return true;

  if (["", "0", "false", "no", "n", "unchecked"].includes(value)) return false;

  return raw.trim();
}

function answerValue(
  field: ParticipantField,
  raw: string,
  phoneCountry: string,
): ParticipantAnswerInput {
  switch (field.type) {
    case "checkbox":
      return checkboxValue(raw);
    case "phone":
      return { country: phoneCountry, text: raw.trim() };
    case "select": {
      const label = raw.trim();

      if (label === "") return null;

      const option = activeParticipantFieldOptions(field.options).find(
        (candidate) => optionLabelKey(candidate.label) === optionLabelKey(label),
      );

      return option ? { optionId: option.id, label: option.label } : { unmatchedLabel: label };
    }

    case "text":
    case "textarea":
      return raw.trim();
    default:
      return casesHandled(field.type);
  }
}

function autoMappings(headers: string[], fields: ParticipantField[]) {
  const normalized = headers.map(normalizeCsvHeader);

  function findHeader(candidates: string[]) {
    const index = normalized.findIndex((header) => candidates.includes(header));

    return index === -1 ? "" : String(index);
  }

  const mappings: MappingState = {};

  mappings.registrationId = findHeader(["registrationid"]);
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
  if (mappings.registrationId) return true;

  if (!mappings.name || !mappings.email) return false;

  return fields.every((field) => !field.required || Boolean(mappings[targetForField(field)]));
}

function buildRows(
  csv: ParsedCsv,
  mappings: MappingState,
  fields: ParticipantField[],
  phoneCountry: string,
) {
  return csv.rows.map((row, index) => {
    const answers = fields.reduce<Record<string, ParticipantAnswerInput>>((acc, field) => {
      const mappedHeader = mappings[targetForField(field)];

      if (mappedHeader) {
        acc[field._id] = answerValue(field, headerValue(row, mappedHeader), phoneCountry);
      }

      return acc;
    }, {});

    return {
      rowNumber: index + 2,
      registrationId: headerValue(row, mappings.registrationId),
      attendeeName: headerValue(row, mappings.name),
      attendeeEmail: headerValue(row, mappings.email),
      answers,
    };
  });
}

function describeImportedParticipants(count: number) {
  return `${count} participant(s)`;
}

function MappingPanel({
  csv,
  fields,
  mappings,
  importing,
  phoneCountry,
  sendConfirmationEmails,
  onSendConfirmationEmailsChange,
  onPhoneCountryChange,
  onMappingChange,
}: {
  csv: ParsedCsv;
  fields: ParticipantField[];
  mappings: MappingState;
  importing: boolean;
  phoneCountry: string;
  sendConfirmationEmails: boolean;
  onSendConfirmationEmailsChange: (checked: boolean) => void;
  onPhoneCountryChange: (country: string) => void;
  onMappingChange: (target: string, value: string) => void;
}) {
  const hasPhoneField = fields.some((field) => field.type === "phone");

  return (
    <Stack gap={3}>
      <Text className="text-sm font-medium">Column mappings</Text>
      <div className="overflow-hidden rounded-md border">
        <MappingSelect
          id="csv-map-registration-id"
          label="Registration ID"
          headers={csv.headers}
          value={mappings.registrationId ?? ""}
          disabled
          onChange={(value) => onMappingChange("registrationId", value)}
        />
        <MappingSelect
          id="csv-map-name"
          label="Name"
          required={!mappings.registrationId}
          headers={csv.headers}
          value={mappings.name ?? ""}
          disabled={importing}
          onChange={(value) => onMappingChange("name", value)}
        />
        <MappingSelect
          id="csv-map-email"
          label="Email"
          required={!mappings.registrationId}
          headers={csv.headers}
          value={mappings.email ?? ""}
          disabled={importing}
          onChange={(value) => onMappingChange("email", value)}
        />
        {fields.map((field) => (
          <MappingSelect
            key={field._id}
            id={`csv-map-${field._id}`}
            label={field.label}
            required={!mappings.registrationId && field.required}
            headers={csv.headers}
            value={mappings[targetForField(field)] ?? ""}
            disabled={importing}
            onChange={(value) => onMappingChange(targetForField(field), value)}
          />
        ))}
        {hasPhoneField ? (
          <PhoneCountryRow
            country={phoneCountry}
            disabled={importing}
            onChange={onPhoneCountryChange}
          />
        ) : null}
      </div>
      {mappings.registrationId ? (
        <Text variant="caption">
          Updates mapped fields by registration ID. Every row must resolve before any changes are
          applied. Maximum 500 rows.
        </Text>
      ) : (
        <Label className="font-normal">
          <IconText
            icon={
              <Checkbox
                checked={sendConfirmationEmails}
                disabled={importing}
                onCheckedChange={(checked) => onSendConfirmationEmailsChange(checked)}
              />
            }
          >
            Send registration and ticket emails to imported participants
          </IconText>
        </Label>
      )}
    </Stack>
  );
}

/** Open a CSV import dialog that auto-maps columns: without a Registration ID column, create Registrations or update a unique email match; with it, update only mapped Participant Field answers, up to 500 rows, with no changes if any row fails. */
export function ImportParticipantsDialog({
  eventId,
  fields,
  handle,
  returnFocus,
}: {
  eventId: Id<"events">;
  fields: ParticipantField[];
  handle: ReturnType<typeof DialogCreateHandle>;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const importBatch = useMutation(api.registrations.importBatch);
  const importByRegistrationId = useMutation(api.registrations.importByRegistrationId);
  const orgCountry = useOrgCountry();
  const [mappings, setMappings] = useState<MappingState>({});
  const [sendConfirmationEmails, setSendConfirmationEmails] = useState(false);
  const [chosenPhoneCountry, setChosenPhoneCountry] = useState<string | null>(null);
  const phoneCountry = chosenPhoneCountry ?? orgCountry;

  const activeFields = useMemo(() => fields.filter(isActiveParticipantField), [fields]);

  const {
    open,
    csv,
    failedRows,
    progress,
    importing,
    mapped,
    handleFile,
    handleImport,
    handleMappingChange,
    handleOpenChange,
  } = useCsvImport({
    parse: parseCsvFile,
    buildRows: (parsed) => buildRows(parsed, mappings, activeFields, phoneCountry),
    runBatch: (rows, auditBatchId) =>
      mappings.registrationId
        ? importByRegistrationId({
            eventId,
            auditBatchId,
            rows: rows.map(({ rowNumber, registrationId, answers }) => ({
              rowNumber,
              registrationId,
              answers,
            })),
          })
        : importBatch({
            eventId,
            auditBatchId,
            rows: rows.map(({ rowNumber, attendeeName, attendeeEmail, answers }) => ({
              rowNumber,
              attendeeName,
              attendeeEmail,
              answers,
            })),
            sendConfirmationEmails,
          }),
    batchSize: mappings.registrationId ? ID_IMPORT_LIMIT + 1 : IMPORT_BATCH_SIZE,
    describeImported: describeImportedParticipants,
    importErrorFallback: "Could not import CSV",
    onParsed: (parsed) => {
      const next = autoMappings(parsed.headers, activeFields);
      const limit = checkParticipantImportLimit(Boolean(next.registrationId), parsed.rows.length);

      if (Result.isFailure(limit)) return Result.fail(limit.failure);

      setMappings(next);

      return Result.succeed(parsed.rows.length > 0 && mappingComplete(next, activeFields));
    },
    onClear: () => {
      setMappings({});
      setSendConfirmationEmails(false);
    },
  });

  function updateMapping(target: string, value: string) {
    const next = { ...mappings, [target]: value };
    setMappings(next);
    handleMappingChange(Boolean(csv?.rows.length) && mappingComplete(next, activeFields));
  }

  return (
    <Dialog handle={handle} open={open} onOpenChange={handleOpenChange}>
      <DialogPopup size="lg" showCloseButton={!importing} finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>Import participants</DialogTitle>
        </DialogHeader>

        <DialogPanel>
          <Stack gap={4}>
            <Stack gap={2}>
              <Label htmlFor="participants-csv">CSV file</Label>
              <CsvFileInput
                id="participants-csv"
                disabled={importing}
                onFile={(file) => void handleFile(file)}
              />
              {csv ? (
                <Text variant="caption">
                  {csv.filename} · <span className="tabular-nums">{csv.rows.length}</span> row(s)
                </Text>
              ) : null}
            </Stack>

            {csv ? (
              <MappingPanel
                csv={csv}
                fields={activeFields}
                mappings={mappings}
                importing={importing}
                phoneCountry={phoneCountry}
                sendConfirmationEmails={sendConfirmationEmails}
                onSendConfirmationEmailsChange={setSendConfirmationEmails}
                onPhoneCountryChange={setChosenPhoneCountry}
                onMappingChange={updateMapping}
              />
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
        </DialogPanel>

        <DialogFooter>
          {importing ? null : <DialogClose render={<Button variant="ghost" />}>Close</DialogClose>}
          <Button onClick={() => void handleImport()} disabled={!mapped || importing}>
            {importing ? "Importing…" : "Import"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function PhoneCountryRow({
  country,
  disabled,
  onChange,
}: {
  country: string;
  disabled: boolean;
  onChange: (country: string) => void;
}) {
  return (
    <div className="grid gap-2 border-t p-3 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,1.25fr)] sm:items-center">
      <Label className="text-sm">
        <span className="font-medium">Country</span>
      </Label>
      <PhoneCountryPicker
        value={country}
        disabled={disabled}
        onChange={onChange}
        className="w-full justify-between rounded-lg border border-input bg-background px-3 py-2 shadow-xs/5"
      />
    </div>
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
        {required ? (
          <Text as="span" variant="error" className="text-sm">
            {" *"}
          </Text>
        ) : null}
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
        <SelectPopup align="start">
          {options.map((option) => (
            <SelectItem key={option.key} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}
