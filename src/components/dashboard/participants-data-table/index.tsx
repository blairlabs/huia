import { useMemo, useState } from "react";
import {
  type Column,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type VisibilityState,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Delete02Icon,
  Edit02Icon,
  FilterIcon,
  MoreHorizontalIcon,
  SortingAZ02Icon,
  ViewIcon,
} from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataTable } from "@/components/ui/data-table";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { answerHasValue } from "@/convex/lib/participantAnswers";
import { DeleteParticipantDialog } from "./delete-participant-dialog";
import { EditParticipantDialog } from "./edit-participant-dialog";
import { FieldValueCell } from "./field-value-cell";
import type { ParticipantField, Registration } from "./types";

function SortableHeader({
  label,
  column,
}: {
  label: string;
  column: Column<Registration, unknown>;
}) {
  const sorted = column.getIsSorted();
  const icon =
    sorted === "asc" ? ArrowUp01Icon : sorted === "desc" ? ArrowDown01Icon : SortingAZ02Icon;
  return (
    <button
      type="button"
      className="-ml-2 inline-flex h-7 items-center gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] font-medium hover:bg-muted hover:text-foreground"
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      {label}
      <HugeiconsIcon icon={icon} size={14} />
    </button>
  );
}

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

function StatusFilter({
  value,
  onChange,
}: {
  value: StatusFilterValue;
  onChange: (value: StatusFilterValue) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm">
            <HugeiconsIcon icon={FilterIcon} size={14} />
            {statusLabels[value]}
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="w-max min-w-44">
        <DropdownMenuLabel>Check-in status</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(nextValue) => onChange(nextValue as StatusFilterValue)}
        >
          {statusOptions.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              className="whitespace-nowrap"
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ColumnVisibilityToggle({
  table,
}: {
  table: ReturnType<typeof useReactTable<Registration>>;
}) {
  const toggleableColumns = table.getAllColumns().filter((col) => col.getCanHide());
  const hasToggleableColumns = toggleableColumns.length > 0;
  if (!hasToggleableColumns) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm">
            <HugeiconsIcon icon={ViewIcon} size={14} />
            Columns
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Toggle columns</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {toggleableColumns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column.id}
            checked={column.getIsVisible()}
            onCheckedChange={(checked) => column.toggleVisibility(checked)}
          >
            {column.columnDef.meta?.label ?? column.id}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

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

  const columns = useMemo(
    () => [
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
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnFiltersChange: setColumnFilters,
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

  function handleStatusFilter(value: StatusFilterValue) {
    table.getColumn("checkIn")?.setFilterValue(value === "all" ? undefined : value);
  }

  const activeStatus =
    (columnFilters.find((filter) => filter.id === "checkIn")?.value as StatusFilterValue) ?? "all";
  const filteredCount = table.getFilteredRowModel().rows.length;
  const totalCount = registrations.length;
  const isFiltered = filteredCount !== totalCount;

  return (
    <Stack gap={4}>
      <Row gap={2} className="flex-wrap">
        <Input
          placeholder="Search by name or email…"
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          className="max-w-xs"
        />
        <StatusFilter value={activeStatus} onChange={handleStatusFilter} />
        <div className="ml-auto">
          <ColumnVisibilityToggle table={table} />
        </div>
      </Row>

      <DataTable table={table} />

      {isFiltered ? (
        <Text variant="muted">
          Showing <span className="tabular-nums">{filteredCount}</span> of{" "}
          <span className="tabular-nums">{totalCount}</span> registration(s)
        </Text>
      ) : null}
    </Stack>
  );
}
