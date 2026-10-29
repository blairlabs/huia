import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useConvex } from "convex/react";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type ColumnVisibilityState,
  useTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, FileExportIcon, PrinterIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { toastError } from "@/lib/toast";
import { answerHasValue } from "@/shared/participant-answers";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { getColumnFilterValue } from "@/components/data-table/get-column-filter-value";
import {
  emailColumn,
  nameColumn,
  participantGlobalFilterFnFor,
  participantTableOptions,
} from "@/features/participants/participant-columns";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useBulkSelection } from "@/components/data-table/use-bulk-selection";
import { editDeleteActions, RowActionsMenu } from "@/components/row-actions-menu";
import { downloadCsv } from "@/lib/csv";
import { BulkDeleteParticipantsDialog } from "@/features/participants/bulk-delete-participants-dialog";
import { DeleteParticipantDialog } from "@/features/participants/delete-participant-dialog";
import { EditParticipantDialog } from "@/features/participants/edit-participant-dialog";
import { FieldValueCell } from "@/features/participants/field-value-cell";
import { ImportParticipantsDialog } from "@/features/participants/import-participants-dialog";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
  type CsvRegistration,
} from "@/features/participants/participant-csv";
import type {
  AnswerValue,
  ParticipantField,
  Registration,
} from "@/features/participants/participant-types";

function ActionsCell({ reg, fields }: { reg: Registration; fields: ParticipantField[] }) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const editableFields = useMemo(
    () =>
      fields.filter(
        (field) =>
          field.archivedAt === undefined || answerHasValue(reg.fieldValues[field._id]?.value),
      ),
    [fields, reg.fieldValues],
  );

  return (
    <div className="flex justify-end">
      <RowActionsMenu
        actions={editDeleteActions(
          () => setEditOpen(true),
          () => setDeleteOpen(true),
        )}
      />
      <EditParticipantDialog
        reg={reg}
        fields={editableFields}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      <DeleteParticipantDialog reg={reg} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </div>
  );
}

function isAnswerValue(value: unknown): value is AnswerValue | undefined {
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

const checkInColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "checkIn",
  meta: { label: "Check-in" },
  accessorFn: (row: Registration) => Boolean(row.ticket?.checkedInAt),
  header: ({ column }) => <SortableHeader label="Check-in" column={column} />,
  cell: ({ row }) => {
    const checked = Boolean(row.getValue("checkIn"));

    return checked ? <Badge>Checked in</Badge> : <Text variant="muted">—</Text>;
  },
  filterFn: (row, _columnId, filterValue: string) => {
    if (filterValue === "all") return true;
    const checked = Boolean(row.original.ticket?.checkedInAt);

    return filterValue === "checked-in" ? checked : !checked;
  },
};

function buildActionsColumn(
  fields: ParticipantField[],
): ColumnDef<DataTableFeatures, Registration> {
  return {
    id: "actions",
    meta: { className: "w-12" },
    enableHiding: false,
    enableSorting: false,
    cell: ({ row }) => <ActionsCell reg={row.original} fields={fields} />,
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
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [exportedAllCount, setExportedAllCount] = useState(0);
  const [exportingSelected, setExportingSelected] = useState(false);

  const columns = useMemo(
    () => [
      selectionColumn<Registration>(),
      nameColumn<Registration>(),
      emailColumn<Registration>(),
      ...buildFieldColumns(fields),
      checkInColumn,
      buildActionsColumn(fields),
    ],
    [fields],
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

  const activeStatus = getColumnFilterValue(
    columnFilters,
    "checkIn",
    "all",
    statusOptions.map((option) => option.value),
  );

  const filteredCount = table.getFilteredRowModel().rows.length;

  async function exportAllParticipants() {
    setExportingAll(true);
    setExportedAllCount(0);

    try {
      const csvChunks: string[] = [];
      let cursor: string | null = null;
      let isDone = false;

      while (!isDone) {
        const result: {
          page: CsvRegistration[];
          continueCursor: string;
          isDone: boolean;
        } = await convex.query(api.registrations.exportPage, {
          eventId,
          paginationOpts: { numItems: 500, cursor },
        });

        const csvChunk = buildParticipantsCsv(result.page, fields, {
          includeHeader: csvChunks.length === 0,
        });

        if (csvChunk) csvChunks.push(csvChunk);
        setExportedAllCount((count) => count + result.page.length);
        cursor = result.continueCursor;
        isDone = result.isDone;
      }

      if (csvChunks.length === 0) {
        csvChunks.push(buildParticipantsCsv([], fields));
      }

      downloadCsv(csvChunks.join("\n"), participantsCsvFilename(eventId));
    } catch (err) {
      toastError(err, "Could not export participants");
    } finally {
      setExportingAll(false);
      setExportedAllCount(0);
    }
  }

  async function exportSelectedParticipants() {
    setExportingSelected(true);

    try {
      const rows = await convex.query(api.registrations.exportByIds, {
        eventId,
        registrationIds: selectedIds,
      });

      downloadCsv(buildParticipantsCsv(rows, fields), participantsCsvFilename(eventId));
    } catch (err) {
      toastError(err, "Could not export selected participants");
    } finally {
      setExportingSelected(false);
    }
  }

  return (
    <DataTablePage
      count={registrations.length}
      filteredCount={filteredCount}
      noun="participant(s)"
      toolbar={
        <>
          <Input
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => void exportAllParticipants()}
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
          <Link
            to="/dashboard/events/$event/printables"
            params={{ event: eventId }}
            search={{ ids: selectedIds.join(",") }}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            <HugeiconsIcon icon={PrinterIcon} size={16} />
            Print badges
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void exportSelectedParticipants()}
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
            {registrations.length === 0 ? (
              <>
                <EmptyTitle>No participants yet</EmptyTitle>
                <EmptyDescription>
                  Participants will appear here once they register.
                </EmptyDescription>
              </>
            ) : (
              <>
                <EmptyTitle>No matching participants</EmptyTitle>
                <EmptyDescription>Try adjusting your search or filters.</EmptyDescription>
              </>
            )}
          </EmptyHeader>
        </Empty>
      }
    >
      <BulkDeleteParticipantsDialog
        registrationIds={selectedIds}
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDeleted={clearSelection}
        onPartial={setSelectedIds}
      />
    </DataTablePage>
  );
}
