import type { Table as TanstackTable } from "@tanstack/react-table";
import type { DataTableFeatures } from "@/components/ui/data-table";

type BulkSelectableRow = { _id: string };

export function useBulkSelection<TData extends BulkSelectableRow>(
  table: TanstackTable<DataTableFeatures, TData>,
) {
  const selectedIds: TData["_id"][] = table
    .getFilteredSelectedRowModel()
    .rows.map((row) => row.original._id);

  return {
    selectedIds,
    selectedCount: selectedIds.length,
    clearSelection: () => table.resetRowSelection(),
    setSelectedIds: (ids: readonly TData["_id"][]) => {
      table.setRowSelection(Object.fromEntries(ids.map((id) => [id, true])));
    },
  };
}
