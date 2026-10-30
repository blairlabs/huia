import { useMemo, useState } from "react";
import { useConvex } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon, PrinterIcon } from "@hugeicons/core-free-icons";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { formatLocalDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";
import type { EventDoc } from "@/lib/convex-queries";
import type { ParticipantField, RegistrationList } from "@/features/participants/participant-types";
import { sortBySurname } from "@/features/participants/participant-surname";
import {
  buildCheckInListEntries,
  type CheckInListField,
} from "@/features/printables/check-in-list";
import { generateCheckInListPdfBlob } from "@/features/printables/pdf/generate-pdf";
import { downloadPdfBlob, pdfFilename, printPdfBlob } from "@/features/printables/print-pdf";

type BusyAction = "print" | "download" | null;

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
  const [busy, setBusy] = useState<BusyAction>(null);
  const [deselectedFieldIds, setDeselectedFieldIds] = useState<Set<string>>(() => new Set());

  const selectedFields = useMemo<CheckInListField[]>(
    () =>
      fields
        .filter((field) => !deselectedFieldIds.has(field._id))
        .map((field) => ({ _id: field._id, label: field.label })),
    [fields, deselectedFieldIds],
  );

  const participantCount = registrations.total ?? registrations.rows.length;
  const canExport = participantCount > 0 && busy === null;

  function toggleField(fieldId: string, checked: boolean) {
    setDeselectedFieldIds((current) => {
      const next = new Set(current);

      if (checked) next.delete(fieldId);
      else next.add(fieldId);

      return next;
    });
  }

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
      const rows = sortBySurname(await fetchRegistrationRows());
      const pdfFields = selectedFields.map((field) => ({ id: field._id, label: field.label }));

      const blob = await generateCheckInListPdfBlob({
        eventName: event.name,
        generatedAtLabel: generatedAtLabel(),
        fields: pdfFields,
        entries: buildCheckInListEntries(rows, selectedFields),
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Check-in list</CardTitle>
        <CardDescription>
          A printable check-in list with a tick column, for when the wifi does not cooperate.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Stack gap={3}>
          <Text variant="muted">
            {participantCount} {participantCount === 1 ? "participant" : "participants"}
          </Text>
          {fields.length > 0 ? (
            <Stack gap={2}>
              <Text variant="muted">Participant Fields on the sheet</Text>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {fields.map((field) => {
                  const id = `check-in-list-field-${field._id}`;

                  return (
                    <div key={field._id} className="flex items-center gap-1.5">
                      <Checkbox
                        id={id}
                        checked={!deselectedFieldIds.has(field._id)}
                        onCheckedChange={(checked) => toggleField(field._id, checked)}
                      />
                      <label htmlFor={id} className="cursor-pointer text-sm leading-snug">
                        {field.label}
                      </label>
                    </div>
                  );
                })}
              </div>
            </Stack>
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
      </CardFooter>
    </Card>
  );
}
