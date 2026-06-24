import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import type { ReactNode } from "react";

type TableSkeletonColumn = {
  id: string;
  header?: string;
  cell: string | ((rowIndex: number) => ReactNode);
  className?: string;
};

export function TableSkeleton({
  columns,
  rows = 5,
}: {
  columns: TableSkeletonColumn[];
  rows?: number;
}) {
  const rowKeys = Array.from({ length: rows }, (_, index) => `skeleton-row-${index}`);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column.id} className={column.className}>
              {column.header ? <Skeleton className={column.header} /> : null}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rowKeys.map((rowKey, rowIndex) => (
          <TableRow key={rowKey}>
            {columns.map((column) => (
              <TableCell key={`${rowKey}-${column.id}`}>
                {typeof column.cell === "function" ? (
                  column.cell(rowIndex)
                ) : (
                  <Skeleton className={column.cell} />
                )}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
