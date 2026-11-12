import { useMemo, useState } from "react";
import { useConvex } from "convex/react";
import {
  type ColumnDef,
  type SortingState,
  type ColumnVisibilityState,
  useTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type DataTableFeatures, dataTableFeatures } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { RowActionsCell } from "@/components/data-table/row-actions-cell";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useBulkSelection } from "@/components/data-table/use-bulk-selection";
import { Text } from "@/components/text";
import { formatDateTime } from "@/lib/format";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { useCsvExport } from "@/hooks/use-csv-export";
import { BulkDeleteWaitlistEntriesDialog } from "@/features/waitlist/bulk-delete-waitlist-entries-dialog";
import { DeleteWaitlistEntryDialog } from "@/features/waitlist/delete-waitlist-entry-dialog";
import { EditWaitlistEntryDialog } from "@/features/waitlist/edit-waitlist-entry-dialog";
import { ImportWaitlistDialog } from "@/features/waitlist/import-waitlist-dialog";
import {
  buildWaitlistCsv,
  waitlistCsvFilename,
  type WaitlistCsvEntry,
} from "@/features/waitlist/waitlist-csv";

type WaitlistEntry = Doc<"waitlistEntries">;

function formatDateCell(value: number | undefined, timeZone: string) {
  if (!value) return "—";

  return formatDateTime(value, timeZone);
}

function ActionsCell({ entry }: { entry: WaitlistEntry }) {
  return (
    <RowActionsCell
      renderEdit={({ open, onOpenChange }) => (
        <EditWaitlistEntryDialog entry={entry} open={open} onOpenChange={onOpenChange} />
      )}
      renderDelete={({ open, onOpenChange }) => (
        <DeleteWaitlistEntryDialog entry={entry} open={open} onOpenChange={onOpenChange} />
      )}
    />
  );
}

function buildColumns(timeZone: string): ColumnDef<DataTableFeatures, WaitlistEntry>[] {
  return [
    selectionColumn<WaitlistEntry>(),
    {
      accessorKey: "name",
      meta: { label: "Name" },
      header: ({ column }) => <SortableHeader label="Name" column={column} />,
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
    },
    {
      accessorKey: "email",
      meta: { label: "Email" },
      header: ({ column }) => <SortableHeader label="Email" column={column} />,
    },
    {
      id: "joinedAt",
      meta: { label: "Joined" },
      accessorFn: (row) => row._creationTime,
      header: ({ column }) => <SortableHeader label="Joined" column={column} />,
      cell: ({ row }) => formatDateCell(row.original._creationTime, timeZone),
    },
    {
      id: "notified",
      meta: { label: "Notified" },
      accessorFn: (row) => Boolean(row.notifiedAt),
      header: ({ column }) => <SortableHeader label="Notified" column={column} />,
      cell: ({ row }) => {
        if (row.original.notifiedAt) return <Badge variant="success">Notified</Badge>;

        if (row.original.notificationError) return <Badge variant="error">Failed</Badge>;

        if (row.original.notificationQueuedAt) return <Badge variant="info">Queued</Badge>;

        return <Text variant="muted">Not sent</Text>;
      },
    },
    {
      id: "actions",
      meta: { className: "w-12" },
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => <ActionsCell entry={row.original} />,
    },
  ];
}

function globalFilter(row: { original: WaitlistEntry }, _columnId: string, filterValue: string) {
  const needle = filterValue.trim().toLowerCase();

  if (!needle) return true;

  return [row.original.name, row.original.email].some((value) =>
    value.toLowerCase().includes(needle),
  );
}

export function WaitlistDataTable({
  eventId,
  eventSlug,
  entries,
}: {
  eventId: Id<"events">;
  eventSlug: string;
  entries: WaitlistEntry[];
}) {
  const convex = useConvex();
  const timeZone = useOrgTimeZone();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilterValue, setGlobalFilterValue] = useState("");
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const columns = useMemo(() => buildColumns(timeZone), [timeZone]);

  const table = useTable({
    features: dataTableFeatures,
    data: entries,
    columns,
    state: { sorting, globalFilter: globalFilterValue, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilterValue,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: globalFilter,
    getRowId: (row) => row._id,
  });

  const { selectedIds, selectedCount, clearSelection, setSelectedIds } = useBulkSelection(table);

  const { exportingAll, exportedAllCount, exportingSelected, exportAll, exportSelected } =
    useCsvExport<WaitlistCsvEntry, Id<"waitlistEntries">>({
      fetchPage: (paginationOpts) =>
        convex.query(api.waitlist.exportPage, { eventId, paginationOpts }),
      fetchSelected: (entryIds) => convex.query(api.waitlist.exportByIds, { eventId, entryIds }),
      buildCsv: (rows, options) => buildWaitlistCsv(rows, options),
      filename: waitlistCsvFilename(eventSlug),
      errorMessages: {
        all: "Could not export waitlist",
        selected: "Could not export selected waitlist entries",
      },
    });

  return (
    <DataTablePage
      count={entries.length}
      filteredCount={table.getFilteredRowModel().rows.length}
      noun="entries"
      toolbar={
        <>
          <Input
            placeholder="Search by name or email…"
            value={globalFilterValue}
            onChange={(e) => setGlobalFilterValue(e.target.value)}
            className="max-w-xs"
          />
          <div className="ml-auto flex flex-wrap gap-2">
            <ImportWaitlistDialog eventId={eventId} />
            <CsvExportButton
              onClick={() => void exportAll()}
              exporting={exportingAll}
              count={exportedAllCount}
            />
            <ColumnVisibilityToggle table={table} />
          </div>
        </>
      }
      bulkBar={
        <BulkActionsBar selectedCount={selectedCount}>
          <CsvExportButton
            onClick={() => void exportSelected(selectedIds)}
            exporting={exportingSelected}
          />
          <Button variant="destructive-outline" size="sm" onClick={() => setBulkDeleteOpen(true)}>
            <HugeiconsIcon icon={Delete02Icon} size={16} />
            Delete
          </Button>
        </BulkActionsBar>
      }
      table={table}
      emptyState={
        <DataTableEmptyState
          isEmpty={entries.length === 0}
          emptyTitle="No waitlist entries yet"
          emptyDescription="Entries will appear here when people join the waitlist."
          noMatchTitle="No matching waitlist entries"
          noMatchDescription="Try adjusting your search."
        />
      }
    >
      <BulkDeleteWaitlistEntriesDialog
        entryIds={selectedIds}
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDeleted={clearSelection}
        onPartial={setSelectedIds}
      />
    </DataTablePage>
  );
}
