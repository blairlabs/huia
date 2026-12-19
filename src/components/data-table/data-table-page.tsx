import type { ReactNode } from "react";
import type { RowData, Table as TanstackTable } from "@tanstack/react-table";
import { DataTable } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Stack } from "@/components/layout";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import type { DataTableToolbarOptions } from "@/components/data-table/data-table-toolbar";

/**
 * Standard data table layout composing `DataTable` with `DataTableToolbar`, an optional `bulkBar`
 * (hidden while `loadingRows` is set), `emptyState`, `footer`, and trailing `children` such as dialogs.
 */
export function DataTablePage<TData extends RowData>({
  toolbar,
  bulkBar,
  table,
  emptyState,
  expandedRow,
  loadingRows,
  loadingRowClassName,
  footer,
  children,
}: {
  toolbar: DataTableToolbarOptions;
  bulkBar?: ReactNode;
  table: TanstackTable<DataTableFeatures, TData>;
  emptyState: ReactNode;
  expandedRow?: { id: string; content: ReactNode };
  loadingRows?: number;
  loadingRowClassName?: string;
  footer: ReactNode;
  children?: ReactNode;
}) {
  const loading = loadingRows !== undefined;

  return (
    <Stack gap={4} className="min-w-0">
      <DataTable
        table={table}
        beforeRows={
          <>
            <DataTableToolbar table={table} options={toolbar} disabled={loading} />
            {loading ? null : bulkBar}
          </>
        }
        afterRows={footer}
        emptyState={emptyState}
        expandedRow={expandedRow}
        loadingRows={loadingRows}
        loadingRowClassName={loadingRowClassName}
      />
      {children}
    </Stack>
  );
}
