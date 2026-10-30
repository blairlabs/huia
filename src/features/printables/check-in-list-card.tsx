import { useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon, FileExportIcon, PrinterIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { downloadCsv } from "@/lib/csv";
import { formatLocalDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";
import type { EventDoc } from "@/lib/convex-queries";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
} from "@/features/participants/participant-csv";
import {
  buildCheckInListEntries,
  CHECK_IN_LIST_VARIANTS,
  checkInListRows,
  checkInListVariantLabel,
  isCheckedIn,
  isCheckInListVariant,
  type CheckInListVariant,
} from "@/features/printables/check-in-list";
import { generateCheckInListPdfBlob } from "@/features/printables/pdf/generate-pdf";
import { downloadPdfBlob, pdfFilename, printPdfBlob } from "@/features/printables/print-pdf";

type BusyAction = "print" | "download" | "csv" | null;

function generatedAtLabel() {
  return formatLocalDateTime(Date.now());
}

export function CheckInListCard({
  event,
  registrations,
  fields,
}: {
  event: Pick<EventDoc, "name" | "slug">;
  registrations: Registration[];
  fields: ParticipantField[];
}) {
  const [variant, setVariant] = useState<CheckInListVariant>("all");
  const [busy, setBusy] = useState<BusyAction>(null);

  const rows = useMemo(() => checkInListRows(registrations, variant), [registrations, variant]);

  const canExport = rows.length > 0 && busy === null;

  async function exportPdf(action: "print" | "download") {
    setBusy(action);

    try {
      const pdfFields = fields.map((field) => ({ id: field._id, label: field.label }));

      const blob = await generateCheckInListPdfBlob({
        eventName: event.name,
        variantLabel: checkInListVariantLabel(variant),
        generatedAtLabel: generatedAtLabel(),
        fields: pdfFields,
        entries: buildCheckInListEntries(rows, fields),
      });

      if (action === "download") downloadPdfBlob(blob, pdfFilename(event.name, "check-in-list"));
      else printPdfBlob(blob);
    } catch (err) {
      toastError(
        err,
        action === "download"
          ? "Could not generate the check-in list"
          : "Could not print the check-in list",
      );
    } finally {
      setBusy(null);
    }
  }

  function exportCsv() {
    setBusy("csv");

    try {
      const csv = buildParticipantsCsv(
        rows.map((row) => ({
          attendeeName: row.attendeeName,
          attendeeEmail: row.attendeeEmail,
          checkedIn: isCheckedIn(row),
          fieldValues: row.fieldValues,
        })),
        fields,
      );

      downloadCsv(csv, participantsCsvFilename(event.slug));
    } catch (err) {
      toastError(err, "Could not export the check-in list");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Check-in list</CardTitle>
        <CardDescription>
          A printable door list with a tick column, for when the wifi does not cooperate.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Stack gap={2}>
          <Select
            items={CHECK_IN_LIST_VARIANTS}
            value={variant}
            onValueChange={(value) => {
              if (isCheckInListVariant(value)) setVariant(value);
            }}
          >
            <SelectTrigger aria-label="Participants to include">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {CHECK_IN_LIST_VARIANTS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Text variant="muted">
            {rows.length} {rows.length === 1 ? "participant" : "participants"}
          </Text>
        </Stack>
      </CardContent>
      <CardFooter className="flex-col items-stretch gap-2">
        <Row gap={2}>
          <Button
            variant="outline"
            className="flex-1"
            disabled={!canExport}
            onClick={() => void exportPdf("print")}
          >
            <HugeiconsIcon icon={PrinterIcon} size={16} />
            {busy === "print" ? "Printing…" : "Print"}
          </Button>
          <Button
            className="flex-1"
            disabled={!canExport}
            onClick={() => void exportPdf("download")}
          >
            <HugeiconsIcon icon={Download04Icon} size={16} />
            {busy === "download" ? "Generating…" : "Download PDF"}
          </Button>
        </Row>
        <Button variant="outline" disabled={!canExport} onClick={exportCsv}>
          <HugeiconsIcon icon={FileExportIcon} size={16} />
          {busy === "csv" ? "Exporting…" : "Download CSV"}
        </Button>
      </CardFooter>
    </Card>
  );
}
