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
  loadingRows,
  loadingRowClassName,
  footer,
  children,
}: {
  title?: ReactNode;
  toolbar: ReactNode;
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

  const controls = (
    <Row gap={2} className="flex-wrap">
      {title ? <Text variant="muted">{title}</Text> : null}
      {toolbar}
    </Row>
  );

  return (
    <Stack gap={4}>
      {loading ? (
        <fieldset disabled className="min-w-0">
          {controls}
        </fieldset>
      ) : (
        controls
      )}
      {loading ? null : bulkBar}
      <DataTable
        table={table}
        emptyState={emptyState}
        expandedRow={expandedRow}
        loadingRows={loadingRows}
        loadingRowClassName={loadingRowClassName}
      />
      {footer}
      {children}
    </Stack>
  );
}
