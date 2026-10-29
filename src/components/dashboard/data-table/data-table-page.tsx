import type { ReactNode } from "react";
import type { RowData, Table as TanstackTable } from "@tanstack/react-table";
import { DataTable, type DataTableFeatures } from "@/components/ui/data-table";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { FilteredCount } from "@/components/dashboard/data-table/filtered-count";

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
  title?: ReactNode;
  count: number;
  filteredCount: number;
  noun: string;
  toolbar: ReactNode;
  bulkBar?: ReactNode;
  table: TanstackTable<DataTableFeatures, TData>;
  emptyState: ReactNode;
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
