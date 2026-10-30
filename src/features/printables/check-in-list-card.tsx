import { useMemo, useState } from "react";
import { useConvex } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon, FileExportIcon, PrinterIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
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
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { formatLocalDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";
import type { EventDoc } from "@/lib/convex-queries";
import type { ParticipantField, RegistrationList } from "@/features/participants/participant-types";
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

type ExportRow = FunctionReturnType<typeof api.registrations.exportPage>["page"][number];

const EXPORT_PAGE_SIZE = 500;

function generatedAtLabel() {
  return formatLocalDateTime(Date.now());
}

export function CheckInListCard({
  event,
  registrations,
  fields,
}: {
  event: Pick<EventDoc, "_id" | "name" | "slug">;
  registrations: RegistrationList;
  fields: ParticipantField[];
}) {
  const convex = useConvex();
  const [variant, setVariant] = useState<CheckInListVariant>("all");
  const [busy, setBusy] = useState<BusyAction>(null);

  const visibleRows = useMemo(
    () => checkInListRows(registrations.rows, variant),
    [registrations.rows, variant],
  );

  const canExport = (visibleRows.length > 0 || registrations.truncated) && busy === null;

  async function fetchRegistrationRows(): Promise<ExportRow[]> {
    return fetchAllPages((cursor) =>
      convex.query(api.registrations.exportPage, {
        eventId: event._id,
        paginationOpts: { numItems: EXPORT_PAGE_SIZE, cursor },
      }),
    );
  }

  async function exportPdf(action: "print" | "download") {
    setBusy(action);

    try {
      const rows = checkInListRows(await fetchRegistrationRows(), variant);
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

  async function exportCsv() {
    setBusy("csv");

    try {
      const rows = checkInListRows(await fetchRegistrationRows(), variant);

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
          A printable check-in list with a tick column, for when the wifi does not cooperate.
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
            {visibleRows.length} {visibleRows.length === 1 ? "participant" : "participants"}
          </Text>
          {registrations.truncated ? (
            <Text variant="muted">
              Only the first {registrations.rows.length} participants are shown here; exports
              include all
              {registrations.total === null ? "" : ` ${registrations.total}`} participants.
            </Text>
          ) : null}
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
        <Button variant="outline" disabled={!canExport} onClick={() => void exportCsv()}>
          <HugeiconsIcon icon={FileExportIcon} size={16} />
          {busy === "csv" ? "Exporting…" : "Download CSV"}
        </Button>
      </CardFooter>
    </Card>
  );
}
