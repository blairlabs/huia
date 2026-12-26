import { SearchIcon } from "lucide-react";
import { Fragment, memo } from "react";
import type { ReactNode } from "react";
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createSortedRowModel,
  flexRender,
  globalFilteringFeature,
  metaHelper,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
} from "@tanstack/react-table";
import type { RowData, Table as TanstackTable } from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Frame } from "@/components/ui/frame";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  sameDataTableRowInputs,
  tableStateKey,
} from "@/components/data-table/data-table-row-inputs";
import type { DataTableRowInputs } from "@/components/data-table/data-table-row-inputs";

/** Shared TanStack Table feature bundle enabling column visibility, column/global filtering, row selection, sorting (`alphanumeric`, `datetime`, `text`), and typed column metadata. */
export const dataTableFeatures = tableFeatures({
  columnFilteringFeature,
  columnVisibilityFeature,
  globalFilteringFeature,
  rowSelectionFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, datetime: sortFn_datetime, text: sortFn_text },
  columnMeta: metaHelper<{ className?: string; label?: string; loadingClassName?: string }>(),
});

/** Type of the shared `dataTableFeatures` configuration for typing `TanstackTable` instances. */
export type DataTableFeatures = typeof dataTableFeatures;

interface DataTableProps<TData extends RowData> {
  table: TanstackTable<DataTableFeatures, TData>;
  beforeRows?: ReactNode;
  afterRows?: ReactNode;
  emptyState?: ReactNode;
  expandedRow?: { id: string; content: ReactNode };
  loadingRows?: number;
  loadingRowClassName?: string;
}

type DataTableRowProps = DataTableRowInputs & { selected: boolean; renderCells: () => ReactNode };

/** A body row that skips rendering while `sameDataTableRowInputs` holds; `renderCells` renders from those same inputs. */
const DataTableRow = memo(
  function DataTableRow({ selected, renderCells }: DataTableRowProps) {
    return <TableRow data-state={selected ? "selected" : undefined}>{renderCells()}</TableRow>;
  },
  (prev, next) => prev.selected === next.selected && sameDataTableRowInputs(prev, next),
);

/** Renders a framed TanStack Table with optional header/footer slots, skeleton loading rows (`loadingRows`), inline `expandedRow` expansion by row ID, and a default empty state when no rows match. */
export function DataTable<TData extends RowData>({
  table,
  beforeRows,
  afterRows,
  emptyState,
  expandedRow,
  loadingRows,
  loadingRowClassName,
}: DataTableProps<TData>) {
  const visibleColumnCount = table.getVisibleLeafColumns().length;
  const stateKey = tableStateKey(table);

  const placeholder =
    loadingRows === undefined ? null : (
      <LoadingRows table={table} count={loadingRows} rowClassName={loadingRowClassName} />
    );

  return (
    <Frame>
      {beforeRows}
      <Table variant="card" aria-busy={placeholder ? true : undefined}>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <TableHead key={header.id} className={header.column.columnDef.meta?.className}>
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {placeholder ??
            (table.getRowModel().rows.length > 0 ? (
              table.getRowModel().rows.map((row, position) => {
                const cells = row.getVisibleCells();

                return (
                  <Fragment key={row.id}>
                    <DataTableRow
                      row={row}
                      position={position}
                      cells={cells}
                      stateKey={stateKey}
                      selected={row.getIsSelected()}
                      renderCells={() =>
                        cells.map((cell) => (
                          <TableCell key={cell.id}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))
                      }
                    />
                    {expandedRow?.id === row.id ? (
                      <TableRow>
                        <TableCell colSpan={visibleColumnCount} className="bg-muted/25 p-0">
                          {expandedRow.content}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={visibleColumnCount}>
                  {emptyState ?? (
                    <EmptyState
                      icon={SearchIcon}
                      title="No results"
                      description="Try adjusting your filters or search."
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
      {afterRows ? <div className="px-2 pt-2 pb-1">{afterRows}</div> : null}
    </Frame>
  );
}

function LoadingRows<TData extends RowData>({
  table,
  count,
  rowClassName,
}: {
  table: TanstackTable<DataTableFeatures, TData>;
  count: number;
  rowClassName?: string;
}) {
  const columns = table.getVisibleLeafColumns();

  return Array.from({ length: count }, (_, row) => (
    <TableRow key={row} aria-hidden className={cn("h-[3.25rem]", rowClassName)}>
      {columns.map((column) => {
        const width = column.columnDef.meta?.loadingClassName;
        const className = cn("delayed-reveal h-4", width ?? "w-20");

        return (
          <TableCell key={column.id}>
            {column.getCanHide() ? <Skeleton className={className} /> : null}
          </TableCell>
        );
      })}
    </TableRow>
  ));
}
