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
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { formatEventDates, formatLocalDateTime } from "@/lib/format";
import { useOrg } from "@/lib/use-org";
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
  event: Pick<EventDoc, "_id" | "name" | "slug" | "startDate" | "endDate" | "location">;
  registrations: RegistrationList;
  fields: ParticipantField[];
}) {
  const convex = useConvex();
  const { org } = useOrg();
  const columnsAnchor = useComboboxAnchor();
  const [busy, setBusy] = useState<BusyAction>(null);
  const [deselectedFieldIds, setDeselectedFieldIds] = useState<Set<string>>(() => new Set());

  const selectedFields = useMemo(
    () => fields.filter((field) => !deselectedFieldIds.has(field._id)),
    [fields, deselectedFieldIds],
  );

  const participantCount = registrations.total ?? registrations.rows.length;
  const canExport = participantCount > 0 && busy === null;

  function selectFields(next: ParticipantField[]) {
    const nextIds = new Set(next.map((field) => field._id));
    setDeselectedFieldIds(
      new Set(fields.filter((field) => !nextIds.has(field._id)).map((field) => field._id)),
    );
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

      const listFields = selectedFields.map<CheckInListField>((field) => ({
        _id: field._id,
        label: field.label,
      }));

      const blob = await generateCheckInListPdfBlob({
        organisationName: org?.name ?? "",
        accentColor: org?.accentColor ?? null,
        eventName: event.name,
        eventDates: formatEventDates(event.startDate, event.endDate),
        location: event.location ?? null,
        generatedAtLabel: generatedAtLabel(),
        fields: listFields,
        entries: buildCheckInListEntries(rows, listFields),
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
            <Field>
              <FieldLabel htmlFor="check-in-list-columns">Columns</FieldLabel>
              <Combobox
                multiple
                autoHighlight
                items={fields}
                value={selectedFields}
                onValueChange={selectFields}
                itemToStringLabel={(field: ParticipantField) => field.label}
                isItemEqualToValue={(item: ParticipantField, value: ParticipantField) =>
                  item._id === value._id
                }
              >
                <ComboboxChips ref={columnsAnchor}>
                  <ComboboxValue>
                    {(values: ParticipantField[]) => (
                      <>
                        {values.map((field) => (
                          <ComboboxChip key={field._id}>{field.label}</ComboboxChip>
                        ))}
                        <ComboboxChipsInput
                          id="check-in-list-columns"
                          placeholder={values.length === 0 ? "Name and email only" : undefined}
                        />
                      </>
                    )}
                  </ComboboxValue>
                </ComboboxChips>
                <ComboboxContent anchor={columnsAnchor}>
                  <ComboboxEmpty>No matching Participant Field.</ComboboxEmpty>
                  <ComboboxList>
                    {(field: ParticipantField) => (
                      <ComboboxItem key={field._id} value={field}>
                        {field.label}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            </Field>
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
