import type { ReactNode } from "react";
import type { RowData, Table as TanstackTable } from "@tanstack/react-table";
import { DataTable, type DataTableFeatures } from "@/components/ui/data-table";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";

export function DataTablePage<TData extends RowData>({
  title,
  toolbar,
  bulkBar,
  table,
  emptyState,
  expandedRow,
  footer,
  children,
}: {
  title?: ReactNode;
  toolbar: ReactNode;
  bulkBar?: ReactNode;
  table: TanstackTable<DataTableFeatures, TData>;
  emptyState: ReactNode;
  expandedRow?: { id: string; content: ReactNode };
  footer: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Stack gap={4}>
      <Row gap={2} className="flex-wrap">
        {title ? <Text variant="muted">{title}</Text> : null}
        {toolbar}
      </Row>
      {bulkBar}
      <DataTable table={table} emptyState={emptyState} expandedRow={expandedRow} />
      {footer}
      {children}
    </Stack>
  );
}
