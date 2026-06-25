import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ComponentType, ReactNode } from "react";

type TableSkeletonCell = ReactNode | ComponentType | ((rowIndex: number) => ReactNode);

type TableSkeletonColumn = {
  id: string;
  header?: ReactNode;
  cell: TableSkeletonCell;
  className?: string;
};

function renderCell(cell: TableSkeletonCell, rowIndex: number): ReactNode {
  if (typeof cell !== "function") return cell;
  if (cell.length > 0) return (cell as (rowIndex: number) => ReactNode)(rowIndex);
  const Cell = cell as ComponentType;
  return <Cell />;
}

export function TableSkeleton({
  columns,
  rows = 5,
  framed = false,
}: {
  columns: TableSkeletonColumn[];
  rows?: number;
  framed?: boolean;
}) {
  const rowKeys = Array.from({ length: rows }, (_, index) => `skeleton-row-${index}`);

  const table = (
    <Table>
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
              <TableCell key={`${rowKey}-${column.id}`}>
                {renderCell(column.cell, rowIndex)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  if (!framed) return table;

  return <div className="overflow-hidden rounded-md border">{table}</div>;
}
