import { useMemo, useState } from "react";
import { useConvex } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  type ColumnDef,
  type SortingState,
  type ColumnVisibilityState,
  useTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, FileExportIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type DataTableFeatures, dataTableFeatures } from "@/components/ui/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useBulkSelection } from "@/components/data-table/use-bulk-selection";
import { editDeleteActions, RowActionsMenu } from "@/components/row-actions-menu";
import { Text } from "@/components/text";
import { downloadCsv } from "@/lib/csv";
import { formatDateTime } from "@/lib/format";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { toastError } from "@/lib/toast";
import { BulkDeleteWaitlistEntriesDialog } from "@/features/waitlist/bulk-delete-waitlist-entries-dialog";
import { DeleteWaitlistEntryDialog } from "@/features/waitlist/delete-waitlist-entry-dialog";
import { EditWaitlistEntryDialog } from "@/features/waitlist/edit-waitlist-entry-dialog";
import { ImportWaitlistDialog } from "@/features/waitlist/import-waitlist-dialog";
import { buildWaitlistCsv, waitlistCsvFilename } from "@/features/waitlist/waitlist-csv";

type WaitlistEntry = Doc<"waitlistEntries">;

function formatDateCell(value: number | undefined, timeZone: string) {
  if (!value) return "—";

  return formatDateTime(value, timeZone);
}

function ActionsCell({ entry }: { entry: WaitlistEntry }) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="flex justify-end">
      <RowActionsMenu
        actions={editDeleteActions(
          () => setEditOpen(true),
          () => setDeleteOpen(true),
        )}
      />
      <EditWaitlistEntryDialog entry={entry} open={editOpen} onOpenChange={setEditOpen} />
      <DeleteWaitlistEntryDialog entry={entry} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </div>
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
        if (row.original.notifiedAt) return <Badge>Notified</Badge>;

        if (row.original.notificationError) return <Badge variant="outline">Failed</Badge>;

        if (row.original.notificationQueuedAt) return <Badge variant="secondary">Queued</Badge>;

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
  const [exportingAll, setExportingAll] = useState(false);
  const [exportedAllCount, setExportedAllCount] = useState(0);
  const [exportingSelected, setExportingSelected] = useState(false);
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

  async function exportAll() {
    setExportingAll(true);
    setExportedAllCount(0);

    try {
      const csvChunks: string[] = [];
      let cursor: string | null = null;
      let isDone = false;

      while (!isDone) {
        const result: FunctionReturnType<typeof api.waitlist.exportPage> = await convex.query(
          api.waitlist.exportPage,
          {
            eventId,
            paginationOpts: { numItems: 500, cursor },
          },
        );

        const csvChunk = buildWaitlistCsv(result.page, { includeHeader: csvChunks.length === 0 });

        if (csvChunk) csvChunks.push(csvChunk);
        setExportedAllCount((count) => count + result.page.length);
        cursor = result.continueCursor;
        isDone = result.isDone;
      }

      if (csvChunks.length === 0) csvChunks.push(buildWaitlistCsv([]));
      downloadCsv(csvChunks.join("\n"), waitlistCsvFilename(eventSlug));
    } catch (err) {
      toastError(err, "Could not export waitlist");
    } finally {
      setExportingAll(false);
      setExportedAllCount(0);
    }
  }

  async function exportSelected() {
    setExportingSelected(true);

    try {
      const rows = await convex.query(api.waitlist.exportByIds, { eventId, entryIds: selectedIds });
      downloadCsv(buildWaitlistCsv(rows), waitlistCsvFilename(eventSlug));
    } catch (err) {
      toastError(err, "Could not export selected waitlist entries");
    } finally {
      setExportingSelected(false);
    }
  }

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
            <Button
              variant="outline"
              size="sm"
              onClick={() => void exportAll()}
              disabled={exportingAll}
            >
              <HugeiconsIcon icon={FileExportIcon} size={16} />
              {exportingAll ? `Exporting ${exportedAllCount}…` : "Export"}
            </Button>
            <ColumnVisibilityToggle table={table} />
          </div>
        </>
      }
      bulkBar={
        <BulkActionsBar selectedCount={selectedCount}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void exportSelected()}
            disabled={exportingSelected}
          >
            <HugeiconsIcon icon={FileExportIcon} size={16} />
            {exportingSelected ? "Exporting…" : "Export"}
          </Button>
          <Button variant="destructive" size="sm" onClick={() => setBulkDeleteOpen(true)}>
            <HugeiconsIcon icon={Delete02Icon} size={16} />
            Delete
          </Button>
        </BulkActionsBar>
      }
      table={table}
      emptyState={
        <Empty className="py-8">
          <EmptyHeader>
            {entries.length === 0 ? (
              <>
                <EmptyTitle>No waitlist entries yet</EmptyTitle>
                <EmptyDescription>
                  Entries will appear here when people join the waitlist.
                </EmptyDescription>
              </>
            ) : (
              <>
                <EmptyTitle>No matching waitlist entries</EmptyTitle>
                <EmptyDescription>Try adjusting your search.</EmptyDescription>
              </>
            )}
          </EmptyHeader>
        </Empty>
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
