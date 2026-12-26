import { createContext, useContext, useMemo, useRef, useState } from "react";
import { useConvex, useAction, useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { toast, toastError } from "@/lib/toast";
import { functionalUpdate, useTable } from "@tanstack/react-table";
import type {
  ColumnDef,
  ColumnVisibilityState,
  SortingState,
  Updater,
} from "@tanstack/react-table";
import { MailIcon, PrinterIcon, UsersIcon, TicketIcon, BanIcon, UploadIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { TicketStatusBadge } from "@/features/tickets/ticket-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogCreateHandle } from "@/components/ui/dialog";
import { dataTableFeatures } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { answerHasValue, participantAnswerValueSchema } from "@/shared/participant-answers";
import { useBadgePrint } from "@/features/badges/use-badge-print";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { CopyTextButton } from "@/components/copy-text-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DataTableFooter } from "@/components/data-table/data-table-footer";
import { DateTimeCell } from "@/components/data-table/date-time-cell";
import { editDeleteActions } from "@/components/row-actions";
import { RowActionsMenu } from "@/components/row-actions-menu";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useCrossPageSelection } from "@/components/data-table/use-cross-page-selection";
import { useCsvExport } from "@/hooks/use-csv-export";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import { useStableValue } from "@/hooks/use-stable-value";
import { EMPTY_TABLE_ROWS, useTablePage } from "@/hooks/use-table-page";
import type { ParticipantsSearch } from "@/features/participants/participants-search";
import { BulkDeleteDialog } from "@/components/bulk-delete-dialog";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { runClientEffect } from "@/lib/run-client-effect";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { DeleteParticipantDialog } from "@/features/participants/delete-participant-dialog";
import { EditParticipantDialog } from "@/features/participants/edit-participant-dialog";
import { FieldValueCell } from "@/features/participants/field-value-cell";
import { PrintBadgesDialog } from "@/features/participants/print-badges-dialog";
import { useDoorListDialog } from "@/features/door-list/use-door-list-dialog";
import { ImportParticipantsDialog } from "@/features/participants/import-participants-dialog";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
} from "@/features/participants/participant-csv";
import type { CsvRegistration } from "@/features/participants/participant-csv";
import { participantsListQuery } from "@/features/events/event-table-queries";
import { SessionCheckInFilterPopover } from "@/features/participants/session-check-in-filter";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import {
  activeSessionCheckInRules,
  checkInSessionLabel,
  isMultiSessionEvent,
  isTicketCheckedInForSession,
  normalizeSessionCheckInFilter,
} from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { countRegistrations } from "@/shared/seats";
import { TABLE_PAGE_SIZE, participantSortSchema } from "@/shared/table-page";
import type { CheckInFilter, ParticipantSort, SessionCheckInFilter } from "@/shared/table-page";
import { casesHandled } from "@/shared/defects";

function ActionsCell({
  reg,
  onPrint,
  printing,
  onEdit,
  onDelete,
  onVoid,
}: {
  reg: Registration;
  onPrint: (reg: Registration) => void;
  printing: boolean;
  onEdit: (reg: Registration) => void;
  onDelete: (reg: Registration) => void;
  onVoid: (reg: Registration) => void;
}) {
  const resendConfirmation = useAction(api.registrations.resendConfirmation);
  const [resending, setResending] = useState(false);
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
    } catch (cause) {
      toastError(cause, "Could not restore ticket. Try again.");
    }
  }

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
          toast.error(
            "We could not find the details for this ticket. Check that the registration still exists.",
          );
          break;
        default:
          casesHandled(result);
      }
    } catch (cause) {
      toastError(
        cause,
        "Could not resend confirmation. The email may have been sent, so check with the participant before trying again.",
      );
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="flex justify-end">
      <RowActionsMenu
        actions={[
          ...(dispute?.canDecide
            ? [
                { label: "Restore ticket", icon: TicketIcon, onClick: () => void restoreTicket() },
                { label: "Void ticket", icon: BanIcon, onClick: () => onVoid(reg) },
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
          ...editDeleteActions(
            () => onEdit(reg),
            () => onDelete(reg),
          ),
        ]}
      />
    </div>
  );
}

function ParticipantRowDialogs({
  fields,
  sessions,
  editingReg,
  onCloseEdit,
  deletingReg,
  onCloseDelete,
  onDeleted,
  voidingReg,
  voidOpen,
  onCloseVoid,
}: {
  fields: ParticipantField[];
  sessions: readonly CheckInSession[];
  editingReg: Registration | null;
  onCloseEdit: () => void;
  deletingReg: Registration | null;
  onCloseDelete: () => void;
  onDeleted: (registrationId: Id<"registrations">) => void;
  voidingReg: Registration | null;
  voidOpen: boolean;
  onCloseVoid: () => void;
}) {
  const decideTicket = useMutation(api.checkouts.disputes.decideDisputedTicket);

  const editableFields = useMemo(
    () =>
      editingReg
        ? fields.filter(
            (field) =>
              isActiveParticipantField(field) ||
              answerHasValue(editingReg.fieldValues[field._id]?.value),
          )
        : [],
    [fields, editingReg],
  );

  return (
    <>
      {editingReg ? (
        <EditParticipantDialog
          key={editingReg._id}
          reg={editingReg}
          fields={editableFields}
          sessions={sessions}
          open
          onOpenChange={(open) => {
            if (!open) onCloseEdit();
          }}
        />
      ) : null}
      {deletingReg ? (
        <DeleteParticipantDialog
          key={deletingReg._id}
          reg={deletingReg}
          open
          onOpenChange={(open) => {
            if (!open) onCloseDelete();
          }}
          onDeleted={() => onDeleted(deletingReg._id)}
        />
      ) : null}
      <ActionConfirmationDialog
        title="Permanently void ticket?"
        description={
          <>
            This prevents {voidingReg?.attendeeName} from entering and releases their place if the
            event has not started. This cannot be undone and does not issue a refund.
          </>
        }
        confirmLabel="Void ticket"
        pendingLabel="Voiding…"
        confirmVariant="destructive"
        errorLabel="Could not void ticket. Try again."
        open={voidOpen}
        onOpenChange={(open) => {
          if (!open) onCloseVoid();
        }}
        onConfirm={async () => {
          if (voidingReg?.ticket) {
            await decideTicket({ ticketId: voidingReg.ticket._id, decision: "void" });
          }
        }}
      />
    </>
  );
}

/** Returns whether two field lists give the same columns: their answer counts change on every registration, the columns don't. */
function sameFieldColumns(
  earlier: readonly ParticipantField[],
  next: readonly ParticipantField[],
): boolean {
  return (
    earlier.length === next.length &&
    earlier.every((field, index) => {
      const nextField = next[index];

      return (
        field._id === nextField?._id &&
        field.label === nextField.label &&
        field.options === nextField.options
      );
    })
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
      const parsed = participantAnswerValueSchema.nullable().safeParse(getValue());
      const value = parsed.success ? (parsed.data ?? undefined) : undefined;

      return <FieldValueCell value={value} options={field.options} />;
    },
    enableSorting: false,
  }));
}

const ticketValidityColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "ticketValidity",
  meta: { label: "Ticket", loadingClassName: "w-14" },
  header: "Ticket",
  enableSorting: false,
  cell: ({ row }) => <TicketStatusBadge restriction={row.original.ticket?.restriction} />,
};

function CheckInCell({ checkedIn }: { checkedIn: boolean | undefined }) {
  return checkedIn ? <Badge variant="success">Checked in</Badge> : <Text variant="muted">—</Text>;
}

const checkInColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "checkIn",
  meta: { label: "Check-in", loadingClassName: "w-12" },
  header: "Check-in",
  enableSorting: false,
  cell: ({ row }) => <CheckInCell checkedIn={row.original.ticket?.hasCheckIn} />,
};

function buildCheckInColumns(
  sessions: readonly CheckInSession[],
): ColumnDef<DataTableFeatures, Registration>[] {
  if (sessions.length <= 1) return [checkInColumn];

  return sessions.map((session) => {
    const label = checkInSessionLabel(session);

    return {
      id: `checkIn_${session.id}`,
      meta: { label },
      header: label,
      enableSorting: false,
      cell: ({ row }) => (
        <CheckInCell
          checkedIn={isTicketCheckedInForSession(row.original.ticket?.checkIns, session.id)}
        />
      ),
    };
  });
}

/** Returns whether two session lists give the same check-in columns: their counts change on every check-in, the columns don't. */
function sameCheckInColumns(
  earlier: readonly CheckInSession[],
  next: readonly CheckInSession[],
): boolean {
  return (
    earlier.length === next.length &&
    earlier.every((session, index) => {
      const nextSession = next[index];

      return (
        session.id === nextSession?.id &&
        checkInSessionLabel(session) === checkInSessionLabel(nextSession)
      );
    })
  );
}

type ParticipantActionsContextValue = {
  onPrint: (reg: Registration) => void;
  printingRegistrationId: Id<"registrations"> | null;
  onEdit: (reg: Registration) => void;
  onDelete: (reg: Registration) => void;
  onVoid: (reg: Registration) => void;
};

const ParticipantActionsContext = createContext<ParticipantActionsContextValue | null>(null);

function ParticipantActionsTableCell({ row }: { row: { original: Registration } }) {
  const ctx = useContext(ParticipantActionsContext);

  if (!ctx) return null;

  return (
    <ActionsCell
      reg={row.original}
      onPrint={ctx.onPrint}
      printing={ctx.printingRegistrationId === row.original._id}
      onEdit={ctx.onEdit}
      onDelete={ctx.onDelete}
      onVoid={ctx.onVoid}
    />
  );
}

const actionsColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "actions",
  meta: { className: "w-12" },
  enableHiding: false,
  enableSorting: false,
  cell: ParticipantActionsTableCell,
};

const statusOptions = [
  { value: "all", label: "All" },
  { value: "checked-in", label: "Checked in" },
  { value: "not-checked-in", label: "Not checked in" },
] as const;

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
  hasCheckInFilter: boolean,
): ColumnDef<DataTableFeatures, Registration>[] {
  const searchReason = searching ? SEARCH_SORT_REASON : undefined;
  const textReason = searchReason ?? (hasCheckInFilter ? CHECK_IN_SORT_REASON : undefined);

  return [
    {
      accessorKey: "attendeeName",
      meta: { label: "Name", loadingClassName: "w-32" },
      header: ({ column }) => (
        <SortableHeader label="Name" column={column} disabledReason={textReason} />
      ),
      cell: ({ row }) => <span className="font-medium">{row.original.attendeeName}</span>,
    },
    {
      accessorKey: "attendeeEmail",
      meta: { label: "Email", loadingClassName: "w-52" },
      header: ({ column }) => (
        <SortableHeader label="Email" column={column} disabledReason={textReason} />
      ),
      cell: ({ row }) => (
        <CopyTextButton masked subject="email address" value={row.original.attendeeEmail} />
      ),
    },
    {
      id: "registered",
      meta: { label: "Registered", loadingClassName: "w-36" },
      accessorFn: (row) => row._creationTime,
      header: ({ column }) => (
        <SortableHeader label="Registered" column={column} disabledReason={searchReason} />
      ),
      cell: ({ row }) => <DateTimeCell value={row.original._creationTime} timeZone={timeZone} />,
    },
  ];
}

function emptyMatchCopy(canNext: boolean, pageNumber: number) {
  if (canNext) {
    return {
      title: "No matches on this page",
      description: "Go to the next page to keep looking.",
    };
  }

  if (pageNumber > 1) {
    return {
      title: "No more matching participants",
      description: "Go back to an earlier page or adjust your filters.",
    };
  }

  return {
    title: "No matching participants",
    description: "Try adjusting your search or filters.",
  };
}

/** The filtered row count when known, subscribing to Check-in counts only for a filter that needs them. */
function useParticipantPageTotal(
  event: Doc<"events">,
  checkIn: CheckInFilter | undefined,
  sessionCheckIn: SessionCheckInFilter | undefined,
): number | null {
  const registered = countRegistrations(event);

  const sessionRules = isMultiSessionEvent(event)
    ? activeSessionCheckInRules(event.checkInSessions, sessionCheckIn)
    : [];

  const { data: counts } = useQuery(
    convexQuery(
      api.events.queries.checkInCounts,
      checkIn && sessionRules.length === 0 ? { eventId: event._id } : "skip",
    ),
  );

  if (sessionRules.length > 0) return null;

  if (checkIn === undefined) return registered;

  if (!counts) return null;

  return checkIn === "checked-in"
    ? counts.checkedInCount
    : Math.max(0, registered - counts.checkedInCount);
}

function ParticipantsCheckInFilter({
  event,
  searching,
  checkIn,
  sessionCheckIn,
  onSearchChange,
}: {
  event: Doc<"events">;
  searching: boolean;
  checkIn: CheckInFilter | undefined;
  sessionCheckIn: SessionCheckInFilter | undefined;
  onSearchChange: (next: ParticipantsSearch) => void;
}) {
  if (isMultiSessionEvent(event)) {
    return (
      <SessionCheckInFilterPopover
        sessions={event.checkInSessions}
        checkIn={searching ? undefined : checkIn}
        sessionCheckIn={searching ? undefined : sessionCheckIn}
        disabled={searching}
        onChange={({ checkIn: nextCheckIn, sessionCheckIn: nextSessionCheckIn }) => {
          const patch: ParticipantsSearch = {
            checkIn: nextCheckIn,
            sessionCheckIn: nextSessionCheckIn,
          };

          if (nextCheckIn || nextSessionCheckIn) patch.sort = "registered";
          onSearchChange(patch);
        }}
      />
    );
  }

  return (
    <ColumnRadioFilter
      menuLabel="Check-in status"
      value={searching ? "all" : (checkIn ?? "all")}
      options={statusOptions}
      disabled={searching}
      onChange={(value) =>
        onSearchChange(
          value === "all"
            ? { checkIn: undefined, sessionCheckIn: undefined }
            : { checkIn: value, sessionCheckIn: undefined, sort: "registered" },
        )
      }
    />
  );
}

function resolveParticipantsQueryState(event: Doc<"events">, search: ParticipantsSearch) {
  const multiSession = isMultiSessionEvent(event);
  const sort = search.sort ?? "registered";
  const order = search.order ?? "desc";
  const term = search.q?.trim() ?? "";
  const checkIn = term ? undefined : search.checkIn;

  const sessionCheckIn =
    multiSession && !term
      ? normalizeSessionCheckInFilter(event.checkInSessions, search.sessionCheckIn)
      : undefined;

  const hasCheckInFilter = Boolean(checkIn || sessionCheckIn);
  const listSort = hasCheckInFilter ? "registered" : sort;

  return { order, term, checkIn, sessionCheckIn, hasCheckInFilter, listSort };
}

/** Render the Event's Participant table with server-paginated rows and controlled search params (merge `onSearchChange` patches into the current search params); actions include export, import, badge printing, door list, and row edit, delete, and void. */
export function ParticipantsDataTable({
  event,
  fields,
  fieldsLoading,
  search,
  onSearchChange,
}: {
  event: Doc<"events">;
  fields: ParticipantField[];
  fieldsLoading: boolean;
  search: ParticipantsSearch;
  onSearchChange: (next: ParticipantsSearch) => void;
}) {
  const eventId = event._id;
  const convex = useConvex();
  const removeMany = useMutation(api.registrations.removeMany);
  const timeZone = useOrgTimeZone();
  const { printBadge, printBadges, printingRegistrationId, batchOutput } = useBadgePrint();
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const [importHandle] = useState(DialogCreateHandle);
  const doorList = useDoorListDialog(event, moreTriggerRef);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [printBadgesOpen, setPrintBadgesOpen] = useState(false);
  const [editingReg, setEditingReg] = useState<Registration | null>(null);
  const [deletingReg, setDeletingReg] = useState<Registration | null>(null);
  const [voidingReg, setVoidingReg] = useState<Registration | null>(null);
  const [voidOpen, setVoidOpen] = useState(false);
  const selection = useCrossPageSelection<"registrations">();

  const { typedTerm, searching, onInputChange } = useSearchTermInput(search.q, (q) =>
    onSearchChange({ q }),
  );

  const queryState = resolveParticipantsQueryState(event, search);

  const pages = useTablePage({
    resetKey: JSON.stringify([
      queryState.listSort,
      queryState.order,
      queryState.checkIn,
      queryState.sessionCheckIn,
      queryState.term,
    ]),
    keepEmptyPages: Boolean(queryState.sessionCheckIn),
    query: (paginationOpts) =>
      queryState.term
        ? convexQuery(api.registrations.searchPage, {
            eventId,
            term: queryState.term,
            paginationOpts,
          })
        : participantsListQuery(eventId, paginationOpts, {
            sort: queryState.listSort,
            order: queryState.order,
            checkIn: queryState.checkIn,
            sessionCheckIn: queryState.sessionCheckIn,
          }),
  });

  const columnFields = useStableValue(fields, sameFieldColumns);
  const columnSessions = useStableValue(event.checkInSessions, sameCheckInColumns);

  const columns = useMemo(
    () => [
      selectionColumn<Registration>(),
      ...buildSortableColumns(timeZone, searching, queryState.hasCheckInFilter),
      ...buildFieldColumns(columnFields),
      ticketValidityColumn,
      ...buildCheckInColumns(columnSessions),
      actionsColumn,
    ],
    [timeZone, searching, queryState.hasCheckInFilter, columnFields, columnSessions],
  );

  const actionsContext = useMemo<ParticipantActionsContextValue>(
    () => ({
      onPrint: (reg) => void printBadge(reg),
      printingRegistrationId,
      onEdit: setEditingReg,
      onDelete: setDeletingReg,
      onVoid: (reg) => {
        setVoidingReg(reg);
        setVoidOpen(true);
      },
    }),
    [printBadge, printingRegistrationId],
  );

  const sorting: SortingState = queryState.term
    ? []
    : [{ id: SORT_COLUMN_IDS[queryState.listSort], desc: queryState.order === "desc" }];

  function changeSorting(updater: Updater<SortingState>) {
    const [next] = functionalUpdate(updater, sorting);

    if (!next) return;
    const nextSort = sortForColumn(next.id);

    if (nextSort) onSearchChange({ sort: nextSort, order: next.desc ? "desc" : "asc" });
  }

  const table = useTable({
    features: dataTableFeatures,
    data: fieldsLoading ? EMPTY_TABLE_ROWS : (pages.rows ?? EMPTY_TABLE_ROWS),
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
      fetchPage: (paginationOpts) =>
        convex.query(api.registrations.exportPage, { eventId, paginationOpts }),
      fetchSelected: (registrationIds) =>
        convex.query(api.registrations.exportByIds, { eventId, registrationIds }),
      buildCsv: (rows, options) =>
        buildParticipantsCsv(rows, fields, timeZone, {
          ...options,
          checkInSessions: event.checkInSessions,
        }),
      filename: participantsCsvFilename(eventId),
      errorMessages: {
        all: "Could not export participants. Try again.",
        selected: "Could not export selected participants. Try again.",
      },
    });

  const total = useParticipantPageTotal(event, queryState.checkIn, queryState.sessionCheckIn);
  const registered = countRegistrations(event);
  const noMatchCopy = emptyMatchCopy(pages.canNext, pages.pageNumber);

  const loadingRows =
    fieldsLoading || pages.rows === undefined
      ? Math.min(8, Math.max(1, total ?? registered))
      : undefined;

  const shownCount = pages.rows?.length;

  return (
    <Stack gap={6}>
      <Text variant="title">Participants</Text>
      <ParticipantActionsContext value={actionsContext}>
        <DataTablePage
          loadingRows={loadingRows}
          toolbar={{
            search: { label: "Search participants", value: typedTerm, onChange: onInputChange },
            filters: (
              <ParticipantsCheckInFilter
                event={event}
                searching={searching}
                checkIn={search.checkIn}
                sessionCheckIn={queryState.sessionCheckIn}
                onSearchChange={onSearchChange}
              />
            ),
            exportAction: {
              onClick: () => void exportAll(),
              exporting: exportingAll,
              disabled: exportingSelected,
              count: exportedAllCount,
            },
            moreActions: [
              ...(doorList.available
                ? [
                    {
                      label: "Print door list",
                      icon: PrinterIcon,
                      disabled: doorList.disabled,
                      onSelect: doorList.open,
                    },
                  ]
                : []),
              { label: "Import", icon: UploadIcon, onSelect: () => importHandle.open(null) },
            ],
            moreTriggerRef,
            showColumns: true,
          }}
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
              noMatchTitle={noMatchCopy.title}
              noMatchDescription={noMatchCopy.description}
            />
          }
          footer={
            <DataTableFooter
              count={
                shownCount === undefined
                  ? undefined
                  : {
                      rowsShown: shownCount,
                      rowsTotal: queryState.term ? null : total,
                      noun: { singular: "registration", plural: "registrations" },
                    }
              }
              page={{
                pageNumber: pages.pageNumber,
                pageCount:
                  queryState.term || total === null
                    ? null
                    : Math.max(1, Math.ceil(total / TABLE_PAGE_SIZE)),
                canPrevious: pages.canPrevious,
                canNext: pages.canNext,
                onPrevious: pages.previous,
                onNext: pages.next,
              }}
            />
          }
        >
          {doorList.dialog}
          <ImportParticipantsDialog
            eventId={eventId}
            fields={fields}
            handle={importHandle}
            returnFocus={moreTriggerRef}
          />
          <BulkDeleteDialog
            count={selection.selectedIds.length}
            noun="participant"
            description="This will permanently delete the selected participants' registrations and tickets. This cannot be undone."
            confirmLabel="Delete participants"
            errorLabel="Could not delete participants"
            open={bulkDeleteOpen}
            onOpenChange={setBulkDeleteOpen}
            onDelete={() =>
              runClientEffect(
                runBatched(
                  convex,
                  selection.selectedIds,
                  BULK_ACTION_BATCH_SIZE,
                  (batch, auditBatchId) => removeMany({ auditBatchId, registrationIds: batch }),
                ),
              )
            }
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
          <ParticipantRowDialogs
            fields={fields}
            sessions={event.checkInSessions}
            editingReg={
              editingReg
                ? (pages.rows?.find((row) => row._id === editingReg._id) ?? editingReg)
                : null
            }
            onCloseEdit={() => setEditingReg(null)}
            deletingReg={deletingReg}
            onCloseDelete={() => setDeletingReg(null)}
            onDeleted={selection.deselect}
            voidingReg={voidingReg}
            voidOpen={voidOpen}
            onCloseVoid={() => setVoidOpen(false)}
          />
        </DataTablePage>
      </ParticipantActionsContext>
    </Stack>
  );
}
