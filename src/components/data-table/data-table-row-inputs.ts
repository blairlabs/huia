/**
 * Everything a `DataTable` body row's cells can render from. A cell renders its column definition, which carries every
 * value the caller's `columns` closes over, with the row's data, place and selection. Other table state, such as sorting,
 * is not an input: a cell must not read it.
 * Context reaches a skipped row's cells on its own. In development `useStaleRowCheck` proves the list complete.
 */
export type DataTableRowInputs = {
  row: { readonly id: string; readonly original: unknown; readonly index: number };
  /** The row's place among the rendered rows. */
  position: number;
  /** Whether this row is selected; other rows' selection is not an input. */
  selected: boolean;
  cells: readonly { readonly id: string; readonly column: { readonly columnDef: unknown } }[];
};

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
    prev.cells.length === next.cells.length &&
    prev.cells.every((cell, index) => {
      const nextCell = next.cells[index];

      return cell.id === nextCell?.id && cell.column.columnDef === nextCell.column.columnDef;
    })
  );
}
