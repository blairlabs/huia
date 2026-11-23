import { useMemo, useState } from "react";
import { useConvex, useAction, useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { toast, toastError } from "@/lib/toast";
import {
  type ColumnDef,
  type ColumnVisibilityState,
  type SortingState,
  type Updater,
  functionalUpdate,
  useTable,
} from "@tanstack/react-table";
import { MailIcon, PrinterIcon, UsersIcon, TicketIcon, BanIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { TicketStatusBadge } from "@/features/tickets/ticket-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dataTableFeatures, type DataTableFeatures } from "@/components/ui/data-table";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { answerHasValue } from "@/shared/participant-answers";
import { useBadgePrint } from "@/features/badges/use-badge-print";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { DateTimeCell } from "@/components/data-table/date-time-cell";
import { RowActionsCell } from "@/components/data-table/row-actions-cell";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useCrossPageSelection } from "@/components/data-table/use-cross-page-selection";
import { useCsvExport } from "@/hooks/use-csv-export";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import { EMPTY_TABLE_ROWS, useTablePage } from "@/hooks/use-table-page";
import type { ParticipantsSearch } from "@/features/participants/participants-search";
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
import { ParticipantsTableSkeleton } from "@/features/participants/participants-table-skeleton";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { countRegistrations } from "@/shared/seats";
import {
  TABLE_PAGE_SIZE,
  participantSortSchema,
  type CheckInFilter,
  type ParticipantSort,
} from "@/shared/table-page";

function ActionsCell({
  reg,
  fields,
  onPrint,
  printing,
  onDeleted,
}: {
  reg: Registration;
  fields: ParticipantField[];
  onPrint: (reg: Registration) => void;
  printing: boolean;
  onDeleted: (registrationId: Id<"registrations">) => void;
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
          <DeleteParticipantDialog
            reg={reg}
            open={open}
            onOpenChange={onOpenChange}
            onDeleted={() => onDeleted(reg._id)}
          />
        )}
      />
      <ActionConfirmationDialog
        title="Permanently void ticket?"
        description={
          <>
            This prevents {reg.attendeeName} from entering and releases their place if the event has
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
  meta: { label: "Ticket" },
  header: "Ticket",
  enableSorting: false,
  cell: ({ row }) => <TicketStatusBadge restriction={row.original.ticket?.restriction} />,
};

const checkInColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "checkIn",
  meta: { label: "Check-in" },
  header: "Check-in",
  enableSorting: false,
  cell: ({ row }) =>
    row.original.ticket?.checkIn.kind === "checked-in" ? (
      <Badge variant="success">Checked in</Badge>
    ) : (
      <Text variant="muted">—</Text>
    ),
};

function buildActionsColumn(
  fields: ParticipantField[],
  onPrint: (reg: Registration) => void,
  printingRegistrationId: Id<"registrations"> | null,
  onDeleted: (registrationId: Id<"registrations">) => void,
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
        onDeleted={onDeleted}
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

const SORT_COLUMN_IDS: Record<ParticipantSort, string> = {
  name: "attendeeName",
  email: "attendeeEmail",
  registered: "registered",
};

const SEARCH_SORT_REASON = "Search results are in order of relevance";
const CHECK_IN_SORT_REASON = "Only Registered sorts while filtering by check-in";

function sortForColumn(columnId: string): ParticipantSort | undefined {
  return participantSortSchema.options.find((sort) => SORT_COLUMN_IDS[sort] === columnId);
}

function buildSortableColumns(
  timeZone: string,
  searching: boolean,
  checkIn: CheckInFilter | undefined,
): ColumnDef<DataTableFeatures, Registration>[] {
  const searchReason = searching ? SEARCH_SORT_REASON : undefined;
  const textReason = searchReason ?? (checkIn ? CHECK_IN_SORT_REASON : undefined);

  return [
    {
      accessorKey: "attendeeName",
      meta: { label: "Name" },
      header: ({ column }) => (
        <SortableHeader label="Name" column={column} disabledReason={textReason} />
      ),
      cell: ({ row }) => <span className="font-medium">{row.original.attendeeName}</span>,
    },
    {
      accessorKey: "attendeeEmail",
      meta: { label: "Email" },
      header: ({ column }) => (
        <SortableHeader label="Email" column={column} disabledReason={textReason} />
      ),
      cell: ({ row }) => (
        <span className="text-muted-foreground">{row.original.attendeeEmail}</span>
      ),
    },
    {
      id: "registered",
      meta: { label: "Registered" },
      accessorFn: (row) => row._creationTime,
      header: ({ column }) => (
        <SortableHeader label="Registered" column={column} disabledReason={searchReason} />
      ),
      cell: ({ row }) => <DateTimeCell value={row.original._creationTime} timeZone={timeZone} />,
    },
  ];
}

function participantPageTotal(event: Doc<"events">, checkIn: CheckInFilter | undefined) {
  const registered = countRegistrations(event);

  if (checkIn === "checked-in") return event.checkedInCount;

  if (checkIn === "not-checked-in") return Math.max(0, registered - event.checkedInCount);

  return registered;
}

export function ParticipantsDataTable({
  event,
  fields,
  search,
  onSearchChange,
}: {
  event: Doc<"events">;
  fields: ParticipantField[];
  search: ParticipantsSearch;
  onSearchChange: (next: ParticipantsSearch) => void;
}) {
  const eventId = event._id;
  const convex = useConvex();
  const timeZone = useOrgTimeZone();
  const { printBadge, printBadges, printingRegistrationId, batchOutput } = useBadgePrint();
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [printBadgesOpen, setPrintBadgesOpen] = useState(false);
  const selection = useCrossPageSelection<"registrations">();

  const { typedTerm, searching, onInputChange } = useSearchTermInput(search.q, (q) =>
    onSearchChange({ q }),
  );

  const sort = search.sort ?? "registered";
  const order = search.order ?? "desc";
  const term = search.q?.trim() ?? "";
  const checkIn = term ? undefined : search.checkIn;
  const listSort = checkIn ? "registered" : sort;

  const pages = useTablePage({
    resetKey: JSON.stringify([listSort, order, checkIn, term]),
    query: (paginationOpts) =>
      term
        ? convexQuery(api.registrations.searchPage, { eventId, term, paginationOpts })
        : convexQuery(api.registrations.listPage, {
            eventId,
            sort: listSort,
            order,
            checkIn,
            paginationOpts,
          }),
  });

  const columns = useMemo(
    () => [
      selectionColumn<Registration>(),
      ...buildSortableColumns(timeZone, searching, search.checkIn),
      ...buildFieldColumns(fields),
      ticketValidityColumn,
      checkInColumn,
      buildActionsColumn(
        fields,
        (reg) => void printBadge(reg),
        printingRegistrationId,
        selection.deselect,
      ),
    ],
    [
      timeZone,
      searching,
      search.checkIn,
      fields,
      printBadge,
      printingRegistrationId,
      selection.deselect,
    ],
  );

  const sorting: SortingState = term
    ? []
    : [{ id: SORT_COLUMN_IDS[listSort], desc: order === "desc" }];

  function changeSorting(updater: Updater<SortingState>) {
    const [next] = functionalUpdate(updater, sorting);
    const nextSort = next ? sortForColumn(next.id) : undefined;

    if (nextSort) onSearchChange({ sort: nextSort, order: next.desc ? "desc" : "asc" });
  }

  const table = useTable({
    features: dataTableFeatures,
    data: pages.rows ?? EMPTY_TABLE_ROWS,
    columns,
    state: { sorting, columnVisibility, rowSelection: selection.rowSelection },
    manualSorting: true,
    manualFiltering: true,
    enableRowSelection: true,
    onSortingChange: changeSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: selection.onRowSelectionChange,
    getRowId: (row) => row._id,
  });

  const { exportingAll, exportedAllCount, exportingSelected, exportAll, exportSelected } =
    useCsvExport<CsvRegistration, Id<"registrations">>({
      beforeDownload: async () => {
        await convex.mutation(api.auditLog.recordEventExport, { eventId, data: "Participants" });
      },
      fetchPage: (paginationOpts) =>
        convex.query(api.registrations.exportPage, { eventId, paginationOpts }),
      fetchSelected: (registrationIds) =>
        convex.query(api.registrations.exportByIds, { eventId, registrationIds }),
      buildCsv: (rows, options) => buildParticipantsCsv(rows, fields, timeZone, options),
      filename: participantsCsvFilename(eventId),
      errorMessages: {
        all: "Could not export participants",
        selected: "Could not export selected participants",
      },
    });

  if (pages.rows === undefined) return <ParticipantsTableSkeleton />;

  const total = participantPageTotal(event, checkIn);
  const registered = countRegistrations(event);

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Participants</Text>
        <Text variant="muted">
          {registered} {registered === 1 ? "registration" : "registrations"}
        </Text>
      </Stack>
      <DataTablePage
        toolbar={
          <>
            <Input
              size="sm"
              placeholder="Search by name or email…"
              value={typedTerm}
              onChange={(e) => onInputChange(e.target.value)}
              className="max-w-xs"
            />
            <ColumnRadioFilter
              menuLabel="Check-in status"
              value={searching ? "all" : (search.checkIn ?? "all")}
              options={statusOptions}
              labels={statusLabels}
              disabled={searching}
              onChange={(value) =>
                onSearchChange(
                  value === "all" ? { checkIn: undefined } : { checkIn: value, sort: "registered" },
                )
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
            selectedCount={selection.selectedCount}
            onExportSelected={() => void exportSelected(selection.selectedIds)}
            exportingSelected={exportingSelected}
            exportDisabled={exportingAll}
            onDelete={() => setBulkDeleteOpen(true)}
          >
            <Button variant="outline" size="sm" onClick={() => setPrintBadgesOpen(true)}>
              <PrinterIcon />
              Print badges
            </Button>
          </BulkActionsBar>
        }
        table={table}
        emptyState={
          <DataTableEmptyState
            icon={UsersIcon}
            isEmpty={registered === 0}
            emptyTitle="No participants yet"
            emptyDescription="Participants will appear here once they register."
            noMatchTitle="No matching participants"
            noMatchDescription="Try adjusting your search or filters."
          />
        }
        footer={
          <DataTablePagination
            pageNumber={pages.pageNumber}
            pageCount={term ? null : Math.max(1, Math.ceil(total / TABLE_PAGE_SIZE))}
            canPrevious={pages.canPrevious}
            canNext={pages.canNext}
            onPrevious={pages.previous}
            onNext={pages.next}
          />
        }
      >
        <BulkDeleteParticipantsDialog
          registrationIds={selection.selectedIds}
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          onDeleted={selection.clearSelection}
          onPartial={selection.setSelectedIds}
        />
        <PrintBadgesDialog
          eventId={eventId}
          registrationIds={selection.selectedIds}
          open={printBadgesOpen}
          onOpenChange={setPrintBadgesOpen}
          printBadges={printBadges}
          batchOutput={batchOutput}
          busy={batchOutput !== null || printingRegistrationId !== null}
        />
      </DataTablePage>
    </Stack>
  );
}
