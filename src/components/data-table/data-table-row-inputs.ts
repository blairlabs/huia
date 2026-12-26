import type { TableState } from "@tanstack/react-table";
import type { DataTableFeatures } from "@/components/ui/data-table";

/**
 * Everything a `DataTable` body row's cells can render from. A cell renders its column definition, which carries every
 * value the caller's `columns` closes over, with the row's data, place and selection and the rest of the table state.
 * Context reaches a skipped row's cells on its own. In development `useStaleRowCheck` proves the list complete.
 */
export type DataTableRowInputs = {
  row: { readonly id: string; readonly original: unknown; readonly index: number };
  /** The row's place among the rendered rows. */
  position: number;
  /** Whether this row is selected; other rows' selection is not an input. */
  selected: boolean;
  cells: readonly { readonly id: string; readonly column: { readonly columnDef: unknown } }[];
  /** `tableStateKey` of the table state the row renders with. */
  stateKey: string;
};

/**
 * Serialises the table state other than row selection (sorting, visibility, filters), so every row re-renders when it
 * changes. Each row compares only its own selection, so selecting a row re-renders that row alone.
 */
export function tableStateKey(table: {
  readonly store: { readonly state: TableState<DataTableFeatures> };
}): string {
  const { rowSelection: _rowSelection, ...shared } = table.store.state;

  return JSON.stringify(shared);
}

/**
 * Returns whether a body row would render the same cells as before, so `DataTable` can skip it. Callers get the skip by
 * keeping `columns` and row objects referentially stable (`useMemo`, TanStack Query's structural sharing); a new
 * column definition or row object re-renders the row.
 */
export function sameDataTableRowInputs(
  prev: DataTableRowInputs,
  next: DataTableRowInputs,
): boolean {
  return (
    prev.row.id === next.row.id &&
    prev.row.original === next.row.original &&
    prev.row.index === next.row.index &&
    prev.position === next.position &&
    prev.selected === next.selected &&
    prev.stateKey === next.stateKey &&
    prev.cells.length === next.cells.length &&
    prev.cells.every((cell, index) => {
      const nextCell = next.cells[index];

      return cell.id === nextCell?.id && cell.column.columnDef === nextCell.column.columnDef;
    })
  );
}
