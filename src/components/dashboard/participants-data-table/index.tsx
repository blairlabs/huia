import { useMemo, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { useConvex } from "convex/react";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
  useReactTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, FileExportIcon, PrinterIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { toastError } from "@/lib/toast";
import { answerHasValue } from "@/convex/lib/participantAnswers";
import { BulkActionsBar } from "@/components/dashboard/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/dashboard/data-table/column-radio-filter";
import { ColumnVisibilityToggle } from "@/components/dashboard/data-table/column-visibility-toggle";
import { FilteredCount } from "@/components/dashboard/data-table/filtered-count";
import { getColumnFilterValue } from "@/components/dashboard/data-table/get-column-filter-value";
import {
  emailColumn,
  nameColumn,
  participantGlobalFilterFnFor,
  participantTableRowModels,
} from "@/components/dashboard/data-table/participant-columns";
import { selectionColumn } from "@/components/dashboard/data-table/selection-column";
import { SortableHeader } from "@/components/dashboard/data-table/sortable-header";
import { editDeleteActions, RowActionsMenu } from "@/components/dashboard/row-actions-menu";
import { downloadCsv } from "@/lib/csv";
import { BulkDeleteParticipantsDialog } from "./bulk-delete-participants-dialog";
import { DeleteParticipantDialog } from "./delete-participant-dialog";
import { EditParticipantDialog } from "./edit-participant-dialog";
import { FieldValueCell } from "./field-value-cell";
import { ImportParticipantsDialog } from "./import-participants-dialog";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
  type CsvRegistration,
} from "./participant-csv";
import type { ParticipantField, Registration } from "./types";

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

function buildFieldColumns(fields: ParticipantField[]): ColumnDef<Registration, unknown>[] {
  return fields.map((field) => ({
    id: `field_${field._id}`,
    meta: { label: field.label },
    header: field.label,
    accessorFn: (row: Registration) => row.fieldValues[field._id]?.value ?? null,
    cell: ({ getValue }: { getValue: () => unknown }) => <FieldValueCell value={getValue()} />,
    enableSorting: false,
  }));
}

const checkInColumn: ColumnDef<Registration, unknown> = {
  id: "checkIn",
  meta: { label: "Check-in" },
  accessorFn: (row: Registration) => Boolean(row.ticket?.checkedInAt),
  header: ({ column }) => <SortableHeader label="Check-in" column={column} />,
  cell: ({ row }) => {
    const checked = row.getValue("checkIn") as boolean;
    return checked ? <Badge>Checked in</Badge> : <Text variant="muted">—</Text>;
  },
  filterFn: (row, _columnId, filterValue: string) => {
    if (filterValue === "all") return true;
    const checked = Boolean(row.original.ticket?.checkedInAt);
    return filterValue === "checked-in" ? checked : !checked;
  },
};

const emailStatusColumn: ColumnDef<Registration, unknown> = {
  id: "emailStatus",
  meta: { label: "Email" },
  accessorFn: (row: Registration) => row.unsubscribedAt !== undefined,
  header: ({ column }) => <SortableHeader label="Email" column={column} />,
  cell: ({ row }) => {
    const unsubscribed = row.getValue("emailStatus") as boolean;
    return unsubscribed ? (
      <Badge variant="destructive">Unsubscribed</Badge>
    ) : (
      <Text variant="muted">—</Text>
    );
  },
  filterFn: (row, _columnId, filterValue: string) => {
    if (filterValue === "all") return true;
    const unsubscribed = row.original.unsubscribedAt !== undefined;
    return filterValue === "unsubscribed" ? unsubscribed : !unsubscribed;
  },
};

function buildActionsColumn(fields: ParticipantField[]): ColumnDef<Registration, unknown> {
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

const statusLabels: Record<StatusFilterValue, string> = Object.fromEntries(
  statusOptions.map((option) => [option.value, option.label]),
) as Record<StatusFilterValue, string>;

const emailStatusOptions = [
  { value: "all", label: "All" },
  { value: "subscribed", label: "Subscribed" },
  { value: "unsubscribed", label: "Unsubscribed" },
] as const;

type EmailFilterValue = (typeof emailStatusOptions)[number]["value"];

const emailStatusLabels: Record<EmailFilterValue, string> = Object.fromEntries(
  emailStatusOptions.map((option) => [option.value, option.label]),
) as Record<EmailFilterValue, string>;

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
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [exportedAllCount, setExportedAllCount] = useState(0);
  const [exportingSelected, setExportingSelected] = useState(false);
  const { org, event } = useParams({ strict: false }) as { org: string; event: string };

  const columns = useMemo(
    () => [
      selectionColumn<Registration>(),
      nameColumn<Registration>(),
      emailColumn<Registration>(),
      ...buildFieldColumns(fields),
      checkInColumn,
      emailStatusColumn,
      buildActionsColumn(fields),
    ],
    [fields],
  );

  const table = useReactTable({
    data: registrations,
    columns,
    state: {
      sorting,
      globalFilter,
      columnVisibility,
      columnFilters,
      rowSelection,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnFiltersChange: setColumnFilters,
    onRowSelectionChange: setRowSelection,
    ...participantTableRowModels,
    globalFilterFn: participantGlobalFilterFnFor<Registration>(),
    getRowId: (row) => row._id,
  });

  const activeStatus = getColumnFilterValue(columnFilters, "checkIn", "all" as StatusFilterValue);
  const activeEmailStatus = getColumnFilterValue(
    columnFilters,
    "emailStatus",
    "all" as EmailFilterValue,
  );
  const filteredCount = table.getFilteredRowModel().rows.length;
  const selectedIds = table
    .getFilteredSelectedRowModel()
    .rows.map((row) => row.original._id as Id<"registrations">);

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
      downloadCsv(csvChunks.join("\n"), participantsCsvFilename(event));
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
      downloadCsv(buildParticipantsCsv(rows, fields), participantsCsvFilename(event));
    } catch (err) {
      toastError(err, "Could not export selected participants");
    } finally {
      setExportingSelected(false);
    }
  }

  return (
    <Stack gap={4}>
      <Row gap={2} className="flex-wrap">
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
        <ColumnRadioFilter
          menuLabel="Email status"
          value={activeEmailStatus}
          options={emailStatusOptions}
          labels={emailStatusLabels}
          onChange={(value) =>
            table.getColumn("emailStatus")?.setFilterValue(value === "all" ? undefined : value)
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
      </Row>

      <BulkActionsBar selectedCount={selectedIds.length}>
        <Link
          to="/dashboard/$org/events/$event/printables"
          params={{ org, event }}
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

      <DataTable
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
      />

      <FilteredCount
        filteredCount={filteredCount}
        totalCount={registrations.length}
        noun="participant(s)"
      />

      <BulkDeleteParticipantsDialog
        registrationIds={selectedIds}
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDeleted={() => setRowSelection({})}
      />
    </Stack>
  );
}
