import type { ColumnFiltersState } from "@tanstack/react-table";

export function getColumnFilterValue<T extends string>(
  columnFilters: ColumnFiltersState,
  columnId: string,
  fallback: T,
  allowed: readonly T[],
): T {
  const value = columnFilters.find((filter) => filter.id === columnId)?.value;

  return allowed.find((option) => option === value) ?? fallback;
}
