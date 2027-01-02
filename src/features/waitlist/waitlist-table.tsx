import { useMemo, useRef, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { convexQuery } from "@convex-dev/react-query";
import { functionalUpdate, useTable } from "@tanstack/react-table";
import type {
  ColumnDef,
  ColumnVisibilityState,
  SortingState,
  Updater,
} from "@tanstack/react-table";
import { HourglassIcon, UploadIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { EventWithRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { dataTableFeatures } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { DialogCreateHandle } from "@/components/ui/dialog";
import { Stack } from "@/components/layout";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { BulkDeleteDialog } from "@/components/bulk-delete-dialog";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { CopyTextButton } from "@/components/copy-text-button";
import { DataTableFooter } from "@/components/data-table/data-table-footer";
import { DateTimeCell } from "@/components/data-table/date-time-cell";
import { editDeleteActions } from "@/components/row-actions";
import { RowActionsMenu } from "@/components/row-actions-menu";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useCrossPageSelection } from "@/components/data-table/use-cross-page-selection";
import { Text } from "@/components/text";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { useCsvExport } from "@/hooks/use-csv-export";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import { EMPTY_TABLE_ROWS, useTablePage } from "@/hooks/use-table-page";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { runClientEffect } from "@/lib/run-client-effect";
import type { WaitlistSearch } from "@/features/waitlist/waitlist-search";
import { DeleteWaitlistEntryDialog } from "@/features/waitlist/delete-waitlist-entry-dialog";
import { EditWaitlistEntryDialog } from "@/features/waitlist/edit-waitlist-entry-dialog";
import { ImportWaitlistDialog } from "@/features/waitlist/import-waitlist-dialog";
import { waitlistListQuery } from "@/features/events/event-table-queries";
import { buildWaitlistCsv, waitlistCsvFilename } from "@/features/waitlist/waitlist-csv";
import type { WaitlistCsvEntry } from "@/features/waitlist/waitlist-csv";
import { TABLE_PAGE_SIZE, waitlistSortSchema } from "@/shared/table-page";
import type { WaitlistSort } from "@/shared/table-page";
import { waitlistNotificationFailure } from "@/shared/waitlist-notification-failure";

const SEARCH_SORT_REASON = "Search results are in order of relevance";

type WaitlistEntry = Doc<"waitlistEntries">;

const SORT_COLUMN_IDS: Record<WaitlistSort, string> = {
  name: "name",
  email: "email",
  joined: "joinedAt",
};

function sortForColumn(columnId: string): WaitlistSort | undefined {
  return waitlistSortSchema.options.find((sort) => SORT_COLUMN_IDS[sort] === columnId);
}

function ActionsCell({
  entry,
  onEdit,
  onDeleted,
}: {
  entry: WaitlistEntry;
  onEdit: (entry: WaitlistEntry) => void;
  onDeleted: (entryId: Id<"waitlistEntries">) => void;
}) {
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="flex justify-end">
      <RowActionsMenu
        actions={editDeleteActions(
          () => onEdit(entry),
          () => setDeleteOpen(true),
        )}
      />
      <DeleteWaitlistEntryDialog
        entry={entry}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={() => onDeleted(entry._id)}
      />
    </div>
  );
}

function buildColumns(
  timeZone: string,
  searching: boolean,
  onEdit: (entry: WaitlistEntry) => void,
  onDeleted: (entryId: Id<"waitlistEntries">) => void,
): ColumnDef<DataTableFeatures, WaitlistEntry>[] {
  const disabledReason = searching ? SEARCH_SORT_REASON : undefined;

  return [
    selectionColumn<WaitlistEntry>(),
    {
      accessorKey: "name",
      meta: { label: "Name", loadingClassName: "w-32" },
      header: ({ column }) => (
        <SortableHeader label="Name" column={column} disabledReason={disabledReason} />
      ),
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
    },
    {
      accessorKey: "email",
      meta: { label: "Email", loadingClassName: "w-44" },
      header: ({ column }) => (
        <SortableHeader label="Email" column={column} disabledReason={disabledReason} />
      ),
      cell: ({ row }) => (
        <CopyTextButton masked subject="email address" value={row.original.email} />
      ),
    },
    {
      id: "joinedAt",
      meta: { label: "Joined", loadingClassName: "w-32" },
      accessorFn: (row) => row._creationTime,
      header: ({ column }) => (
        <SortableHeader label="Joined" column={column} disabledReason={disabledReason} />
      ),
      cell: ({ row }) => <DateTimeCell value={row.original._creationTime} timeZone={timeZone} />,
    },
    {
      id: "notified",
      meta: { label: "Notified", loadingClassName: "w-20" },
      header: "Notified",
      enableSorting: false,
      cell: ({ row }) => {
        if (row.original.notifiedAt) return <Badge variant="success">Notified</Badge>;

        if (waitlistNotificationFailure(row.original)) return <Badge variant="error">Failed</Badge>;

        if (row.original.notificationQueuedAt) return <Badge variant="info">Queued</Badge>;

        return <Text variant="muted">Not sent</Text>;
      },
    },
    {
      id: "actions",
      meta: { className: "w-12" },
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => <ActionsCell entry={row.original} onEdit={onEdit} onDeleted={onDeleted} />,
    },
  ];
}

/** Waitlist table for one Event with server-backed search, sort and paging plus CSV import/export and single or bulk deletion, reporting search changes as patches and defaulting to newest joins first. */
export function WaitlistDataTable({
  event,
  search,
  onSearchChange,
}: {
  event: EventWithRegistrationCounts;
  search: WaitlistSearch;
  onSearchChange: (patch: WaitlistSearch) => void;
}) {
  const eventId = event._id;
  const convex = useConvex();
  const removeMany = useMutation(api.waitlist.removeMany);
  const timeZone = useOrgTimeZone();
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const [importHandle] = useState(DialogCreateHandle);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [editing, setEditing] = useState<WaitlistEntry | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const selection = useCrossPageSelection<"waitlistEntries">();

  const { typedTerm, searching, onInputChange } = useSearchTermInput(search.q, (q) =>
    onSearchChange({ q }),
  );

  const sort = search.sort ?? "joined";
  const order = search.order ?? "desc";
  const term = search.q?.trim() ?? "";

  const pages = useTablePage({
    resetKey: JSON.stringify([sort, order, term]),
    query: (paginationOpts) =>
      term
        ? convexQuery(api.waitlist.searchPage, { eventId, term, paginationOpts })
        : waitlistListQuery(eventId, paginationOpts, { sort, order }),
  });

  const columns = useMemo(
    () => buildColumns(timeZone, searching, setEditing, selection.deselect),
    [timeZone, searching, selection.deselect],
  );

  const sorting: SortingState = term ? [] : [{ id: SORT_COLUMN_IDS[sort], desc: order === "desc" }];

  function changeSorting(updater: Updater<SortingState>) {
    const [next] = functionalUpdate(updater, sorting);

    if (!next) return;
    const nextSort = sortForColumn(next.id);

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
    useCsvExport<WaitlistCsvEntry, Id<"waitlistEntries">>({
      fetchPage: (paginationOpts) =>
        convex.query(api.waitlist.exportPage, { eventId, paginationOpts }),
      fetchSelected: (entryIds) => convex.query(api.waitlist.exportByIds, { eventId, entryIds }),
      buildCsv: (rows, options) => buildWaitlistCsv(rows, timeZone, options),
      filename: waitlistCsvFilename(event.slug),
      errorMessages: {
        all: "Could not export waitlist",
        selected: "Could not export selected waitlist entries",
      },
    });

  const total = event.waitlistCount;

  const loadingRows = pages.rows === undefined ? Math.min(8, Math.max(1, total)) : undefined;

  const shownCount = pages.rows?.length;

  return (
    <Stack gap={6}>
      <Text variant="title">Waitlist</Text>
      <DataTablePage
        loadingRows={loadingRows}
        toolbar={{
          search: { label: "Search waitlist", value: typedTerm, onChange: onInputChange },
          exportAction: {
            onClick: () => void exportAll(),
            exporting: exportingAll,
            disabled: exportingSelected,
            count: exportedAllCount,
          },
          moreActions: [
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
          />
        }
        table={table}
        emptyState={
          <DataTableEmptyState
            icon={HourglassIcon}
            isEmpty={total === 0}
            emptyTitle="No waitlist entries yet"
            emptyDescription="Entries will appear here when people join the waitlist."
            noMatchTitle="No matching waitlist entries"
            noMatchDescription="Try adjusting your search."
          />
        }
        footer={
          <DataTableFooter
            count={
              shownCount === undefined
                ? undefined
                : {
                    rowsShown: shownCount,
                    rowsTotal: term ? null : total,
                    noun: { singular: "waitlist entry", plural: "waitlist entries" },
                  }
            }
            page={{
              pageNumber: pages.pageNumber,
              pageCount: term ? null : Math.max(1, Math.ceil(total / TABLE_PAGE_SIZE)),
              canPrevious: pages.canPrevious,
              canNext: pages.canNext,
              onPrevious: pages.previous,
              onNext: pages.next,
            }}
          />
        }
      >
        {editing ? (
          <EditWaitlistEntryDialog
            key={editing._id}
            entry={editing}
            open
            onOpenChange={() => setEditing(null)}
          />
        ) : null}
        <BulkDeleteDialog
          count={selection.selectedIds.length}
          noun="waitlist entry"
          pluralNoun="waitlist entries"
          description="This will permanently delete the selected waitlist entries. This cannot be undone."
          confirmLabel="Delete entries"
          errorLabel="Could not delete waitlist entries"
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          onDelete={() =>
            runClientEffect(
              runBatched(
                convex,
                selection.selectedIds,
                BULK_ACTION_BATCH_SIZE,
                (batch, auditBatchId) => removeMany({ auditBatchId, entryIds: batch }),
              ),
            )
          }
          onDeleted={selection.clearSelection}
          onPartial={selection.setSelectedIds}
        />
        <ImportWaitlistDialog
          eventId={eventId}
          handle={importHandle}
          returnFocus={moreTriggerRef}
        />
      </DataTablePage>
    </Stack>
  );
}
