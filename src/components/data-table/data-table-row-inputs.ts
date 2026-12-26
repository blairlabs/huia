/**
 * Everything a `DataTable` body row's cells can render from. A cell renders its column definition, which carries every
 * value the caller's `columns` closes over, with the row's data and place and the table state. Context reaches a
 * skipped row's cells on its own.
 */
export type DataTableRowInputs = {
  row: { readonly id: string; readonly original: unknown; readonly index: number };
  /** The row's place among the rendered rows. */
  position: number;
  cells: readonly { readonly id: string; readonly column: { readonly columnDef: unknown } }[];
  /** `tableStateKey` of the table state the row renders with. */
  stateKey: string;
};

/**
 * Serialises the whole table state (selection, sorting, visibility, filters), so every row re-renders on any state
 * change a cell could read through `row` or `table`. Table state is plain data and small.
 */
export function tableStateKey(table: { readonly store: { readonly state: unknown } }): string {
  return JSON.stringify(table.store.state);
}

/**
 * True when a body row would render the same cells as before, so `DataTable` can skip it. Callers get the skip by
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
    prev.stateKey === next.stateKey &&
    prev.cells.length === next.cells.length &&
    prev.cells.every((cell, index) => {
      const nextCell = next.cells[index];

      return cell.id === nextCell?.id && cell.column.columnDef === nextCell.column.columnDef;
    })
  );
}
