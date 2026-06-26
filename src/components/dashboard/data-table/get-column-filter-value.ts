import type { ColumnFiltersState } from "@tanstack/react-table";

export function getColumnFilterValue<T extends string>(
  columnFilters: ColumnFiltersState,
  columnId: string,
  fallback: T,
): T {
  return (
    (columnFilters.find((filter) => filter.id === columnId)?.value as T | undefined) ?? fallback
  );
}
