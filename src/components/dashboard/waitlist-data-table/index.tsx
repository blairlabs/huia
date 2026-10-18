import { useMemo, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, FileExportIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { BulkDeleteDialog } from "@/components/dashboard/bulk-delete-dialog";
import { BulkActionsBar } from "@/components/dashboard/data-table/bulk-actions-bar";
import { ColumnVisibilityToggle } from "@/components/dashboard/data-table/column-visibility-toggle";
import { FilteredCount } from "@/components/dashboard/data-table/filtered-count";
import { selectionColumn } from "@/components/dashboard/data-table/selection-column";
import { SortableHeader } from "@/components/dashboard/data-table/sortable-header";
import { editDeleteActions, RowActionsMenu } from "@/components/dashboard/row-actions-menu";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { chunk } from "@/lib/chunk";
import { toastError } from "@/lib/toast";
import { DeleteWaitlistEntryDialog } from "./delete-waitlist-entry-dialog";
import { EditWaitlistEntryDialog } from "./edit-waitlist-entry-dialog";
import { ImportWaitlistDialog } from "./import-waitlist-dialog";
import { downloadCsv } from "@/lib/csv";
import { buildWaitlistCsv, waitlistCsvFilename } from "./waitlist-csv";

const BULK_ACTION_BATCH_SIZE = 100;

type WaitlistEntry = Doc<"waitlistEntries">;

function formatDate(value: number | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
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

function buildColumns(): ColumnDef<WaitlistEntry, unknown>[] {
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
      cell: ({ row }) => formatDate(row.original._creationTime),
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
  const removeMany = useMutation(api.waitlist.removeMany);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilterValue, setGlobalFilterValue] = useState("");
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [exportedAllCount, setExportedAllCount] = useState(0);
  const [exportingSelected, setExportingSelected] = useState(false);
  const columns = useMemo(() => buildColumns(), []);

  const table = useReactTable({
    data: entries,
    columns,
    state: { sorting, globalFilter: globalFilterValue, columnVisibility, rowSelection },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilterValue,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    globalFilterFn: globalFilter,
    getRowId: (row) => row._id,
  });

  const selectedIds = table
    .getFilteredSelectedRowModel()
    .rows.map((row) => row.original._id as Id<"waitlistEntries">);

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
    <Stack gap={4}>
      <Row gap={2} className="flex-wrap">
        <Input
          placeholder="Search by name or email…"
          value={globalFilterValue}
          onChange={(e) => setGlobalFilterValue(e.target.value)}
          className="max-w-xs"
        />
        <FilteredCount
          filteredCount={table.getFilteredRowModel().rows.length}
          totalCount={entries.length}
          noun="entries"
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
      </Row>

      <BulkActionsBar selectedCount={selectedIds.length}>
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

      <DataTable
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
      />

      <BulkDeleteDialog
        count={selectedIds.length}
        noun="waitlist entry"
        description="This will permanently delete the selected waitlist entries. This cannot be undone."
        confirmLabel="Delete entries"
        errorLabel="Could not delete waitlist entries"
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDelete={async () => {
          for (const batch of chunk(selectedIds, BULK_ACTION_BATCH_SIZE)) {
            await removeMany({ entryIds: batch });
          }
        }}
        onDeleted={() => setRowSelection({})}
      />
    </Stack>
  );
}
