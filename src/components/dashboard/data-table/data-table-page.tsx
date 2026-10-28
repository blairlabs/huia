import type { ReactNode } from "react";
import type { RowData, Table as TanstackTable } from "@tanstack/react-table";
import { DataTable, type DataTableFeatures } from "@/components/ui/data-table";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { FilteredCount } from "@/components/dashboard/data-table/filtered-count";

/**
 * Page shell shared by the dashboard data tables. Renders the header row,
 * bulk action bar, table, and filtered count in the same order everywhere.
 */
export function DataTablePage<TData extends RowData>({
  title,
  count,
  filteredCount,
  noun,
  toolbar,
  bulkBar,
  table,
  emptyState,
  children,
}: {
  /** Muted label before the toolbar, typically the total row count. */
  title?: ReactNode;
  /** Number of rows before filtering. */
  count: number;
  /** Number of rows left after filtering. */
  filteredCount: number;
  /** Plural noun for the filtered count summary, e.g. "participant(s)". */
  noun: string;
  /** Search, filters, and page actions shown in the header. */
  toolbar: ReactNode;
  /** Bulk actions rendered while at least one row is selected. */
  bulkBar?: ReactNode;
  table: TanstackTable<DataTableFeatures, TData>;
  emptyState: ReactNode;
  /** Dialogs owned by the page. */
  children?: ReactNode;
}) {
  return (
    <Stack gap={4}>
      <Row gap={2} className="flex-wrap">
        {title ? <Text variant="muted">{title}</Text> : null}
        {toolbar}
      </Row>
      {bulkBar}
      <DataTable table={table} emptyState={emptyState} />
      <FilteredCount filteredCount={filteredCount} totalCount={count} noun={noun} />
      {children}
    </Stack>
  );
}
