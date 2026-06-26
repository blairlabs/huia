import { useMemo, useState } from "react";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Edit02Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataTable } from "@/components/ui/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { answerHasValue } from "@/convex/lib/participantAnswers";
import { BulkActionsBar } from "@/components/dashboard/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/dashboard/data-table/column-radio-filter";
import { ColumnVisibilityToggle } from "@/components/dashboard/data-table/column-visibility-toggle";
import { FilteredCount } from "@/components/dashboard/data-table/filtered-count";
import { getColumnFilterValue } from "@/components/dashboard/data-table/get-column-filter-value";
import { selectionColumn } from "@/components/dashboard/data-table/selection-column";
import { SortableHeader } from "@/components/dashboard/data-table/sortable-header";
import { BulkDeleteParticipantsDialog } from "./bulk-delete-participants-dialog";
import { DeleteParticipantDialog } from "./delete-participant-dialog";
import { EditParticipantDialog } from "./edit-participant-dialog";
import { FieldValueCell } from "./field-value-cell";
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
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon-sm" title="Actions">
              <HugeiconsIcon icon={MoreHorizontalIcon} size={16} />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setEditOpen(true)}>
            <HugeiconsIcon icon={Edit02Icon} size={16} />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
            <HugeiconsIcon icon={Delete02Icon} size={16} />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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

const nameColumn: ColumnDef<Registration, unknown> = {
  accessorKey: "attendeeName",
  meta: { label: "Name" },
  header: ({ column }) => <SortableHeader label="Name" column={column} />,
  cell: ({ row }) => <span className="font-medium">{row.getValue("attendeeName")}</span>,
};

const emailColumn: ColumnDef<Registration, unknown> = {
  accessorKey: "attendeeEmail",
  meta: { label: "Email" },
  header: ({ column }) => <SortableHeader label="Email" column={column} />,
  cell: ({ row }) => <span className="text-muted-foreground">{row.getValue("attendeeEmail")}</span>,
};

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

export function ParticipantsDataTable({
  registrations,
  fields,
}: {
  registrations: Registration[];
  fields: ParticipantField[];
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const columns = useMemo(
    () => [
      selectionColumn<Registration>(),
      nameColumn,
      emailColumn,
      ...buildFieldColumns(fields),
      checkInColumn,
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
    enableRowSelection: true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: (row, _columnId, filterValue: string) => {
      const search = filterValue.toLowerCase();
      return (
        row.original.attendeeName.toLowerCase().includes(search) ||
        row.original.attendeeEmail.toLowerCase().includes(search)
      );
    },
    getRowId: (row) => row._id,
  });

  const activeStatus = getColumnFilterValue(columnFilters, "checkIn", "all" as StatusFilterValue);
  const filteredCount = table.getFilteredRowModel().rows.length;
  const selectedIds = table
    .getFilteredSelectedRowModel()
    .rows.map((row) => row.original._id as Id<"registrations">);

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
        <div className="ml-auto">
          <ColumnVisibilityToggle table={table} />
        </div>
      </Row>

      <BulkActionsBar selectedCount={selectedIds.length}>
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
                  <EmptyTitle>No registrations yet</EmptyTitle>
                  <EmptyDescription>
                    Registrations will appear here when attendees sign up.
                  </EmptyDescription>
                </>
              ) : (
                <>
                  <EmptyTitle>No matching registrations</EmptyTitle>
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
        noun="registration(s)"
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
