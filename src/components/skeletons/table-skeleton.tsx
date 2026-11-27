import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ComponentType, ReactNode } from "react";
import { Frame } from "@/components/ui/frame";
import { Row, Stack } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { cn } from "@/lib/utils";

type TableSkeletonCell = ReactNode | ComponentType | ((rowIndex: number) => ReactNode);

export type TableSkeletonColumn = {
  id: string;
  header?: ReactNode;
  cell: TableSkeletonCell;
  className?: string;
};

function isRowRenderer(cell: TableSkeletonCell): cell is (rowIndex: number) => ReactNode {
  return typeof cell === "function" && cell.length > 0;
}

function isComponent(cell: TableSkeletonCell): cell is ComponentType {
  return typeof cell === "function";
}

function renderCell(cell: TableSkeletonCell, rowIndex: number): ReactNode {
  if (isRowRenderer(cell)) return cell(rowIndex);

  if (isComponent(cell)) {
    const Cell = cell;

    return <Cell />;
  }

  return cell;
}

export function TableSkeleton({
  columns,
  rows = 5,
  framed = false,
  frameClassName,
}: {
  columns: TableSkeletonColumn[];
  rows?: number;
  framed?: boolean;
  frameClassName?: string;
}) {
  const rowKeys = Array.from({ length: rows }, (_, index) => `skeleton-row-${index}`);

  const table = (
    <Table variant={framed ? "card" : "default"}>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column.id} className={column.className}>
              {column.header ?? null}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rowKeys.map((rowKey, rowIndex) => (
          <TableRow key={rowKey}>
            {columns.map((column) => (
              <TableCell key={`${rowKey}-${column.id}`} className={column.className}>
                {renderCell(column.cell, rowIndex)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  if (!framed) return table;

  return <Frame className={frameClassName}>{table}</Frame>;
}

export function SelectCellSkeleton() {
  return <Skeleton className="size-4 rounded-md" />;
}

export function TableToolbarSkeleton({
  filters = 1,
  actions = 2,
}: {
  filters?: number;
  actions?: number;
}) {
  return (
    <Row gap={2} className="flex-wrap">
      <Skeleton className="h-7 w-64 max-w-xs rounded-lg" />
      {Array.from({ length: filters }, (_, index) => (
        <Skeleton key={`filter-${index}`} className="h-7 w-24 rounded-lg" />
      ))}
      {actions > 0 ? (
        <Row gap={2} className="ms-auto">
          {Array.from({ length: actions }, (_, index) => (
            <Skeleton key={`action-${index}`} className="h-7 w-24 rounded-lg" />
          ))}
        </Row>
      ) : null}
    </Row>
  );
}

export function TablePaginationSkeleton({ className }: { className?: string }) {
  return (
    <Row className={cn("justify-between", className)}>
      <LineSkeleton className="w-20 text-sm" />
      <Row gap={2}>
        <Skeleton className="h-7 w-20 rounded-lg" />
        <Skeleton className="h-7 w-16 rounded-lg" />
      </Row>
    </Row>
  );
}

export function DataTableSkeleton({
  columns,
  rows = 10,
  filters = 1,
  actions = 2,
  pagination = true,
}: {
  columns: TableSkeletonColumn[];
  rows?: number;
  filters?: number;
  actions?: number;
  pagination?: boolean;
}) {
  return (
    <Stack gap={4}>
      <TableToolbarSkeleton filters={filters} actions={actions} />
      <TableSkeleton framed rows={rows} columns={columns} />
      {pagination ? <TablePaginationSkeleton /> : null}
    </Stack>
  );
}
