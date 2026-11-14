import type { Doc } from "@/convex/_generated/dataModel";
import type { ColumnDef, FilterFn } from "@tanstack/react-table";
import { dataTableFeatures, type DataTableFeatures } from "@/components/ui/data-table";
import { SortableHeader } from "@/components/data-table/sortable-header";

export type ParticipantRow = Pick<Doc<"registrations">, "_id" | "attendeeName" | "attendeeEmail">;

export function nameColumn<T extends ParticipantRow>(): ColumnDef<DataTableFeatures, T> {
  return {
    accessorKey: "attendeeName",
    meta: { label: "Name" },
    header: ({ column }) => <SortableHeader label="Name" column={column} />,
    cell: ({ row }) => <span className="font-medium">{row.getValue("attendeeName")}</span>,
  };
}

export function emailColumn<T extends ParticipantRow>(): ColumnDef<DataTableFeatures, T> {
  return {
    accessorKey: "attendeeEmail",
    meta: { label: "Email" },
    header: ({ column }) => <SortableHeader label="Email" column={column} />,
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.getValue("attendeeEmail")}</span>
    ),
  };
}

export function participantGlobalFilterFnFor<T extends ParticipantRow>(): FilterFn<
  DataTableFeatures,
  T
> {
  return (row, _columnId, filterValue) => {
    const search = String(filterValue).toLowerCase();

    return (
      row.original.attendeeName.toLowerCase().includes(search) ||
      row.original.attendeeEmail.toLowerCase().includes(search)
    );
  };
}

export const participantTableOptions = {
  features: dataTableFeatures,
  enableRowSelection: true as const,
};
