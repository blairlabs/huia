import { useMemo, useState } from "react";
import { useConvex, useAction, useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { toast, toastError } from "@/lib/toast";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type ColumnVisibilityState,
  useTable,
} from "@tanstack/react-table";
import { MailIcon, PrinterIcon, UsersIcon, TicketIcon, BanIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { TicketStatusBadge } from "@/features/tickets/ticket-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Text } from "@/components/text";
import { answerHasValue } from "@/shared/participant-answers";
import { useBadgePrint } from "@/features/printables/use-badge-print";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { getColumnFilterValue } from "@/components/data-table/get-column-filter-value";
import {
  emailColumn,
  nameColumn,
  participantGlobalFilterFnFor,
  participantTableOptions,
} from "@/features/participants/participant-columns";
import { RowActionsCell } from "@/components/data-table/row-actions-cell";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useBulkSelection } from "@/components/data-table/use-bulk-selection";
import { useCsvExport } from "@/hooks/use-csv-export";
import { BulkDeleteParticipantsDialog } from "@/features/participants/bulk-delete-participants-dialog";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { DeleteParticipantDialog } from "@/features/participants/delete-participant-dialog";
import { EditParticipantDialog } from "@/features/participants/edit-participant-dialog";
import { FieldValueCell } from "@/features/participants/field-value-cell";
import { PrintBadgesDialog } from "@/features/participants/print-badges-dialog";
import { ImportParticipantsDialog } from "@/features/participants/import-participants-dialog";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
  type CsvRegistration,
} from "@/features/participants/participant-csv";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import { isActiveParticipantField } from "@/shared/participant-field-state";

function ActionsCell({
  reg,
  fields,
  onPrint,
  printing,
}: {
  reg: Registration;
  fields: ParticipantField[];
  onPrint: (reg: Registration) => void;
  printing: boolean;
}) {
  const resendConfirmation = useAction(api.registrations.resendConfirmation);
  const [resending, setResending] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const decideTicket = useMutation(api.checkouts.disputes.decideDisputedTicket);

  const { data: dispute } = useQuery(
    convexQuery(
      api.checkouts.disputes.disputedTicket,
      reg.ticket?.restriction ? { ticketId: reg.ticket._id } : "skip",
    ),
  );

  async function restoreTicket() {
    if (!reg.ticket) return;

    try {
      await decideTicket({ ticketId: reg.ticket._id, decision: "restore" });
      toast.success("Ticket restored");
    } catch (error) {
      toastError(error, "Could not restore ticket");
    }
  }

  const editableFields = useMemo(
    () =>
      fields.filter(
        (field) =>
          isActiveParticipantField(field) || answerHasValue(reg.fieldValues[field._id]?.value),
      ),
    [fields, reg.fieldValues],
  );

  async function handleResend() {
    if (resending) return;

    setResending(true);

    try {
      const result = await resendConfirmation({ registrationId: reg._id });

      switch (result.status) {
        case "sent":
          toast.success(`Confirmation email sent to ${reg.attendeeEmail}`);
          break;
        case "suppressed":
          toast.error(emailSuppressionMessage(result.reason));
          break;
        case "missing":
          toast.error("We could not find the details for this ticket.");
          break;
      }
    } catch (err) {
      toastError(err, "Could not resend confirmation");
    } finally {
      setResending(false);
    }
  }

  return (
    <>
      <RowActionsCell
        extraActions={[
          ...(dispute?.canDecide
            ? [
                { label: "Restore ticket", icon: TicketIcon, onClick: () => void restoreTicket() },
                { label: "Void ticket", icon: BanIcon, onClick: () => setVoidOpen(true) },
              ]
            : []),
          {
            label: printing ? "Printing…" : "Print badge",
            icon: PrinterIcon,
            onClick: () => {
              if (!printing) onPrint(reg);
            },
          },
          {
            label: resending ? "Sending confirmation…" : "Resend confirmation",
            icon: MailIcon,
            onClick: () => void handleResend(),
          },
        ]}
        renderEdit={({ open, onOpenChange }) => (
          <EditParticipantDialog
            reg={reg}
            fields={editableFields}
            open={open}
            onOpenChange={onOpenChange}
          />
        )}
        renderDelete={({ open, onOpenChange }) => (
          <DeleteParticipantDialog reg={reg} open={open} onOpenChange={onOpenChange} />
        )}
      />
      <ActionConfirmationDialog
        title="Permanently void ticket?"
        description={
          <>
            This prevents {reg.attendeeName} from entering and releases their place if the Event has
            not started. This cannot be undone and does not issue a refund.
          </>
        }
        confirmLabel="Void ticket"
        pendingLabel="Voiding…"
        confirmVariant="destructive"
        errorLabel="Could not void ticket"
        open={voidOpen}
        onOpenChange={setVoidOpen}
        onConfirm={async () => {
          if (reg.ticket) await decideTicket({ ticketId: reg.ticket._id, decision: "void" });
        }}
      />
    </>
  );
}

function isAnswerValue(value: unknown): value is ParticipantAnswerValue | undefined {
  return (
    value === undefined || value === null || typeof value === "string" || typeof value === "boolean"
  );
}

function buildFieldColumns(
  fields: ParticipantField[],
): ColumnDef<DataTableFeatures, Registration>[] {
  return fields.map((field) => ({
    id: `field_${field._id}`,
    meta: { label: field.label },
    header: field.label,
    accessorFn: (row: Registration) => row.fieldValues[field._id]?.value ?? null,
    cell: ({ getValue }) => {
      const value = getValue();

      return <FieldValueCell value={isAnswerValue(value) ? value : undefined} />;
    },
    enableSorting: false,
  }));
}

const ticketValidityColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "ticketValidity",
  header: "Ticket",
  cell: ({ row }) => <TicketStatusBadge restriction={row.original.ticket?.restriction} />,
};

const checkInColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "checkIn",
  meta: { label: "Check-in" },
  accessorFn: (row: Registration) => row.ticket?.checkIn.kind === "checked-in",
  header: ({ column }) => <SortableHeader label="Check-in" column={column} />,
  cell: ({ row }) => {
    const checked = Boolean(row.getValue("checkIn"));

    return checked ? <Badge variant="success">Checked in</Badge> : <Text variant="muted">—</Text>;
  },
  filterFn: (row, _columnId, filterValue: string) => {
    if (filterValue === "all") return true;
    const checked = row.original.ticket?.checkIn.kind === "checked-in";

    return filterValue === "checked-in" ? checked : !checked;
  },
};

function buildActionsColumn(
  fields: ParticipantField[],
  onPrint: (reg: Registration) => void,
  printingRegistrationId: Id<"registrations"> | null,
): ColumnDef<DataTableFeatures, Registration> {
  return {
    id: "actions",
    meta: { className: "w-12" },
    enableHiding: false,
    enableSorting: false,
    cell: ({ row }) => (
      <ActionsCell
        reg={row.original}
        fields={fields}
        onPrint={onPrint}
        printing={printingRegistrationId === row.original._id}
      />
    ),
  };
}

const statusOptions = [
  { value: "all", label: "All" },
  { value: "checked-in", label: "Checked in" },
  { value: "not-checked-in", label: "Not checked in" },
] as const;

type StatusFilterValue = (typeof statusOptions)[number]["value"];

const statusLabels: Record<StatusFilterValue, string> = {
  all: "All",
  "checked-in": "Checked in",
  "not-checked-in": "Not checked in",
};

export function ParticipantsDataTable({
  eventId,
  registrations,
  fields,
}: {
  eventId: Id<"events">;
  registrations: Registration[];
  fields: ParticipantField[];
}) {
  const convex = useConvex();
  const { printBadge, printBadges, printingRegistrationId, batchOutput } = useBadgePrint();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [printBadgesOpen, setPrintBadgesOpen] = useState(false);

  const columns = useMemo(
    () => [
      selectionColumn<Registration>(),
      nameColumn<Registration>(),
      emailColumn<Registration>(),
      ...buildFieldColumns(fields),
      ticketValidityColumn,
      checkInColumn,
      buildActionsColumn(fields, (reg) => void printBadge(reg), printingRegistrationId),
    ],
    [fields, printBadge, printingRegistrationId],
  );

  const table = useTable({
    data: registrations,
    columns,
    state: {
      sorting,
      globalFilter,
      columnVisibility,
      columnFilters,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnFiltersChange: setColumnFilters,
    ...participantTableOptions,
    globalFilterFn: participantGlobalFilterFnFor<Registration>(),
    getRowId: (row) => row._id,
  });

  const { selectedIds, selectedCount, clearSelection, setSelectedIds } = useBulkSelection(table);

  const selectedRegistrations = table.getFilteredSelectedRowModel().rows.map((row) => row.original);

  const activeStatus = getColumnFilterValue(
    columnFilters,
    "checkIn",
    "all",
    statusOptions.map((option) => option.value),
  );

  const filteredCount = table.getFilteredRowModel().rows.length;

  const { exportingAll, exportedAllCount, exportingSelected, exportAll, exportSelected } =
    useCsvExport<CsvRegistration, Id<"registrations">>({
      fetchPage: (paginationOpts) =>
        convex.query(api.registrations.exportPage, { eventId, paginationOpts }),
      fetchSelected: (registrationIds) =>
        convex.query(api.registrations.exportByIds, { eventId, registrationIds }),
      buildCsv: (rows, options) => buildParticipantsCsv(rows, fields, options),
      filename: participantsCsvFilename(eventId),
      errorMessages: {
        all: "Could not export participants",
        selected: "Could not export selected participants",
      },
    });

  return (
    <DataTablePage
      count={registrations.length}
      filteredCount={filteredCount}
      noun="participant(s)"
      toolbar={
        <>
          <Input
            size="sm"
            placeholder="Search by name or email…"
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            className="max-w-xs"
          />
          <ColumnRadioFilter
            menuLabel="Check-in status"
            value={activeStatus}
            options={statusOptions}
            labels={statusLabels}
            onChange={(value) =>
              table.getColumn("checkIn")?.setFilterValue(value === "all" ? undefined : value)
            }
          />
          <div className="ml-auto flex flex-wrap gap-2">
            <ImportParticipantsDialog eventId={eventId} fields={fields} />
            <CsvExportButton
              onClick={() => void exportAll()}
              exporting={exportingAll}
              disabled={exportingSelected}
              count={exportedAllCount}
            />
            <ColumnVisibilityToggle table={table} />
          </div>
        </>
      }
      bulkBar={
        <BulkActionsBar
          selectedCount={selectedCount}
          onExportSelected={() => void exportSelected(selectedIds)}
          exportingSelected={exportingSelected}
          exportDisabled={exportingAll}
          onDelete={() => setBulkDeleteOpen(true)}
        >
          <Button variant="outline" size="sm" onClick={() => setPrintBadgesOpen(true)}>
            <PrinterIcon size={16} />
            Print badges
          </Button>
        </BulkActionsBar>
      }
      table={table}
      emptyState={
        <DataTableEmptyState
          icon={UsersIcon}
          isEmpty={registrations.length === 0}
          emptyTitle="No participants yet"
          emptyDescription="Participants will appear here once they register."
          noMatchTitle="No matching participants"
          noMatchDescription="Try adjusting your search or filters."
        />
      }
    >
      <BulkDeleteParticipantsDialog
        registrationIds={selectedIds}
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDeleted={clearSelection}
        onPartial={setSelectedIds}
      />
      <PrintBadgesDialog
        eventId={eventId}
        registrations={selectedRegistrations}
        open={printBadgesOpen}
        onOpenChange={setPrintBadgesOpen}
        printBadges={printBadges}
        batchOutput={batchOutput}
        busy={batchOutput !== null || printingRegistrationId !== null}
      />
    </DataTablePage>
  );
}
