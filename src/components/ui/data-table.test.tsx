// @vitest-environment happy-dom
import { act, createContext, use, useEffect, useMemo, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { createRoot } from "react-dom/client";
import { useTable } from "@tanstack/react-table";
import type { ColumnDef, RowSelectionState } from "@tanstack/react-table";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { DataTable, dataTableFeatures } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { itemAt } from "@/shared/item-at-test-helper";

type Person = { id: string; name: string };

const PEOPLE: readonly Person[] = [
  { id: "ana", name: "Ana" },
  { id: "ben", name: "Ben" },
];

const nameColumn: ColumnDef<DataTableFeatures, Person> = {
  id: "name",
  cell: ({ row }) => row.original.name,
};

/** What the harness re-renders with; `columns` reads anything else it needs through closures. */
type HarnessProps = {
  columns: readonly ColumnDef<DataTableFeatures, Person>[];
  rows?: readonly Person[];
  rowSelection?: RowSelectionState;
  enableRowSelection?: boolean;
  /** Changes nothing a row reads, so `DataTable` skips every row. */
  tick?: number;
};

const NO_SELECTION: RowSelectionState = {};

function Harness({
  columns,
  rows = PEOPLE,
  rowSelection = NO_SELECTION,
  enableRowSelection = true,
  tick = 0,
}: HarnessProps) {
  const table = useTable({
    features: dataTableFeatures,
    data: rows,
    columns,
    state: { rowSelection },
    enableRowSelection,
    getRowId: (row) => row.id,
  });

  return (
    <section data-tick={tick}>
      <DataTable table={table} />
    </section>
  );
}

let container: HTMLElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  container.remove();
});

function mount(node: ReactNode) {
  const root = createRoot(container);

  act(() => root.render(node));

  return {
    render: (next: ReactNode) => act(() => root.render(next)),
    unmount: () => act(() => root.unmount()),
  };
}

function rowText(position: number): string {
  return itemAt([...container.querySelectorAll("tbody tr")], position).textContent ?? "";
}

function rowState(position: number): string | undefined {
  return itemAt([...container.querySelectorAll<HTMLTableRowElement>("tbody tr")], position).dataset
    .state;
}

const STALE_ROW = /DataTable skipped row ana, but rendering it again changed cell 1/;

function RefTable({ tick, onRef }: { tick: number; onRef: (ref: RefObject<string>) => void }) {
  const ref = useRef("first");

  useEffect(() => {
    onRef(ref);
  }, [onRef]);

  const columns = useMemo<ColumnDef<DataTableFeatures, Person>[]>(
    () => [{ id: "label", cell: () => ref.current }],
    [],
  );

  return <Harness columns={columns} tick={tick} />;
}

test("the stale row check fails a cell that reads a ref", () => {
  const refs: RefObject<string>[] = [];
  const table = mount(<RefTable tick={0} onRef={(ref) => refs.push(ref)} />);

  expect(rowText(0)).toBe("first");
  itemAt(refs, 0).current = "second";

  expect(() => table.render(<RefTable tick={1} onRef={() => {}} />)).toThrow(STALE_ROW);
  table.unmount();
});

let moduleLabel = "first";

const moduleStateColumns: ColumnDef<DataTableFeatures, Person>[] = [
  { id: "label", cell: () => moduleLabel },
];

test("the stale row check fails a cell that reads module state", () => {
  const table = mount(<Harness columns={moduleStateColumns} />);

  moduleLabel = "second";

  expect(() => table.render(<Harness columns={moduleStateColumns} tick={1} />)).toThrow(STALE_ROW);
  table.unmount();
});

const optionsColumns: ColumnDef<DataTableFeatures, Person>[] = [
  { id: "selectable", cell: ({ table }) => String(table.options.enableRowSelection) },
];

test("the stale row check fails a cell that reads table options", () => {
  const table = mount(<Harness columns={optionsColumns} />);

  expect(rowText(0)).toBe("true");
  expect(() =>
    table.render(<Harness columns={optionsColumns} enableRowSelection={false} />),
  ).toThrow(STALE_ROW);
  table.unmount();
});

const Greeting = createContext("Hello");

function GreetingCell({ row }: { row: { original: Person } }) {
  return `${use(Greeting)} ${row.original.name}`;
}

const pureColumns: ColumnDef<DataTableFeatures, Person>[] = [
  nameColumn,
  { id: "greeting", cell: GreetingCell },
  { id: "selected", cell: ({ row }) => (row.getIsSelected() ? "selected" : "not selected") },
];

function GreetingTable({ greeting, ...props }: HarnessProps & { greeting: string }) {
  return (
    <Greeting value={greeting}>
      <Harness {...props} />
    </Greeting>
  );
}

test("rows whose cells read only row inputs and context stay current without tripping the check", () => {
  const table = mount(<GreetingTable greeting="Hello" columns={pureColumns} />);

  expect(rowText(0)).toBe("AnaHello Ananot selected");

  table.render(<GreetingTable greeting="Hello" columns={pureColumns} tick={1} />);
  table.render(<GreetingTable greeting="Kia ora" columns={pureColumns} tick={1} />);
  expect(rowText(0)).toBe("AnaKia ora Ananot selected");

  table.render(
    <GreetingTable greeting="Kia ora" columns={pureColumns} rowSelection={{ ben: true }} />,
  );
  expect([rowState(0), rowState(1)]).toEqual([undefined, "selected"]);
  expect(rowText(1)).toBe("BenKia ora Benselected");

  table.render(
    <GreetingTable
      greeting="Kia ora"
      columns={pureColumns}
      rowSelection={{ ben: true }}
      rows={[{ id: "ana", name: "Aroha" }, itemAt(PEOPLE, 1)]}
    />,
  );
  expect(rowText(0)).toBe("ArohaKia ora Arohanot selected");

  table.unmount();
});
