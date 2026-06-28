import {
  type ColumnDef,
  type FilterFn,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
} from "@tanstack/react-table";
import { SortableHeader } from "@/components/dashboard/data-table/sortable-header";

export type ParticipantRow = {
  _id: string;
  attendeeName: string;
  attendeeEmail: string;
};

export function nameColumn<T extends ParticipantRow>(): ColumnDef<T, unknown> {
  return {
    accessorKey: "attendeeName",
    meta: { label: "Name" },
    header: ({ column }) => <SortableHeader label="Name" column={column} />,
    cell: ({ row }) => <span className="font-medium">{row.getValue("attendeeName")}</span>,
  };
}

export function emailColumn<T extends ParticipantRow>(): ColumnDef<T, unknown> {
  return {
    accessorKey: "attendeeEmail",
    meta: { label: "Email" },
    header: ({ column }) => <SortableHeader label="Email" column={column} />,
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.getValue("attendeeEmail")}</span>
    ),
  };
}

export function participantGlobalFilterFnFor<T extends ParticipantRow>(): FilterFn<T> {
  return (row, _columnId, filterValue) => {
    const search = String(filterValue).toLowerCase();
    return (
      row.original.attendeeName.toLowerCase().includes(search) ||
      row.original.attendeeEmail.toLowerCase().includes(search)
    );
  };
}

export const participantTableRowModels = {
  enableRowSelection: true as const,
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
  getFilteredRowModel: getFilteredRowModel(),
};
