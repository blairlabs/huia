import { expect, test } from "vite-plus/test";
import {
  sameDataTableRowInputs,
  tableStateKey,
} from "@/components/data-table/data-table-row-inputs";
import type { DataTableRowInputs } from "@/components/data-table/data-table-row-inputs";

const nameColumn = { columnDef: { id: "name" } };
const emailColumn = { columnDef: { id: "email" } };
const original = { name: "Ana" };

const inputs: DataTableRowInputs = {
  row: { id: "row", original, index: 0 },
  position: 0,
  cells: [
    { id: "row_name", column: nameColumn },
    { id: "row_email", column: emailColumn },
  ],
  stateKey: tableStateKey({ store: { state: { rowSelection: {} } } }),
};

test("a row with the same data, place, columns and table state is skipped", () => {
  expect(
    sameDataTableRowInputs(inputs, {
      ...inputs,
      row: { id: "row", original, index: 0 },
      cells: [
        { id: "row_name", column: nameColumn },
        { id: "row_email", column: emailColumn },
      ],
      stateKey: tableStateKey({ store: { state: { rowSelection: {} } } }),
    }),
  ).toBe(true);
});

test.each<{ change: string; next: DataTableRowInputs }>([
  { change: "row data", next: { ...inputs, row: { ...inputs.row, original: { ...original } } } },
  { change: "data index", next: { ...inputs, row: { ...inputs.row, index: 1 } } },
  { change: "rendered position", next: { ...inputs, position: 1 } },
  {
    change: "table state",
    next: {
      ...inputs,
      stateKey: tableStateKey({ store: { state: { rowSelection: { row: true } } } }),
    },
  },
  { change: "hidden column", next: { ...inputs, cells: inputs.cells.slice(0, 1) } },
  { change: "column order", next: { ...inputs, cells: inputs.cells.toReversed() } },
  {
    change: "column definition",
    next: {
      ...inputs,
      cells: [
        { id: "row_name", column: { columnDef: { id: "name" } } },
        { id: "row_email", column: emailColumn },
      ],
    },
  },
])("a change in $change re-renders the row", ({ next }) => {
  expect(sameDataTableRowInputs(inputs, next)).toBe(false);
});
