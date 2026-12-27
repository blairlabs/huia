// @vitest-environment happy-dom
import {
  act,
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode, RefObject } from "react";
import { createRoot } from "react-dom/client";
import { useTable } from "@tanstack/react-table";
import type { ColumnDef, RowSelectionState, SortingState } from "@tanstack/react-table";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { CopyTextButton } from "@/components/copy-text-button";
import { AlertDialog, AlertDialogPopup, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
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
  sorting?: SortingState;
  /** Changes nothing a row reads, so `DataTable` skips every row. */
  tick?: number;
};

const NO_SELECTION: RowSelectionState = {};
const NO_SORTING: SortingState = [];

function Harness({
  columns,
  rows = PEOPLE,
  rowSelection = NO_SELECTION,
  enableRowSelection = true,
  sorting = NO_SORTING,
  tick = 0,
}: HarnessProps) {
  const table = useTable({
    features: dataTableFeatures,
    data: rows,
    columns,
    state: { rowSelection, sorting },
    manualSorting: true,
    enableRowSelection,
    getRowId: (row) => row.id,
  });

  return (
    <section data-tick={tick}>
      <DataTable table={table} emptyState={null} afterRows={null} />
    </section>
  );
}

let container: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  container.remove();
  vi.useRealTimers();
});

/** Runs the stale row check, which waits for a task after the commit that skipped rows. */
function runStaleRowCheck() {
  act(() => {
    vi.runAllTimers();
  });
}

function mount(node: ReactNode) {
  const root = createRoot(container);

  act(() => root.render(node));

  return {
    render: (next: ReactNode) => {
      act(() => root.render(next));
      runStaleRowCheck();
    },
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

const stateColumns: ColumnDef<DataTableFeatures, Person>[] = [
  { id: "sorted", cell: ({ table }) => String(table.store.state.sorting.length > 0) },
];

test("the stale row check fails a cell that reads table state", () => {
  const table = mount(<Harness columns={stateColumns} />);

  expect(rowText(0)).toBe("false");
  expect(() =>
    table.render(<Harness columns={stateColumns} sorting={[{ id: "sorted", desc: true }]} />),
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

type MenuProps = { open: boolean; onClose: () => void };

const Menu = createContext<MenuProps>({ open: false, onClose: () => {} });

/** Settles its label a commit after it closes, as a Base UI menu does. */
function MenuCell() {
  const { open, onClose } = use(Menu);
  const [label, setLabel] = useState("open");

  useLayoutEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the late update is what this cell reproduces
    if (!open) setLabel("closed");
  }, [open]);

  return <Button onClick={onClose}>{label}</Button>;
}

const menuColumns: ColumnDef<DataTableFeatures, Person>[] = [{ id: "menu", cell: MenuCell }];

function MenuTable() {
  const [open, setOpen] = useState(true);
  const menu = useMemo(() => ({ open, onClose: () => setOpen(false) }), [open]);

  return (
    <Menu value={menu}>
      <Harness columns={menuColumns} tick={Number(open)} />
    </Menu>
  );
}

test("the stale row check ignores state a cell sets for itself while the table renders", () => {
  const table = mount(<MenuTable />);

  act(() => container.querySelector("button")?.click());
  runStaleRowCheck();

  expect(rowText(0)).toBe("closed");
  table.unmount();
});

const copyColumns: ColumnDef<DataTableFeatures, Person>[] = [
  {
    id: "copy",
    cell: ({ row }) => <CopyTextButton subject="email address" value={row.original.name} />,
  },
];

function DialogTable({ open, tick }: { open: boolean; tick: number }) {
  return (
    <>
      <Harness columns={copyColumns} tick={tick} />
      {open ? (
        <AlertDialog open>
          <AlertDialogPopup>
            <AlertDialogTitle>Delete participant?</AlertDialogTitle>
          </AlertDialogPopup>
        </AlertDialog>
      ) : null}
    </>
  );
}

/** Unmounts the dialog in the commit that re-renders the skipped rows, so its clean-up lands between the two snapshots. */
test("the stale row check ignores aria-hidden that an open dialog sets on cells", () => {
  const root = createRoot(container);
  const hidden = () => container.querySelector("tbody button")?.getAttribute("aria-hidden");

  act(() => root.render(<DialogTable open tick={0} />));
  act(() => root.render(<DialogTable open tick={1} />));
  expect(hidden()).toBe("true");

  act(() => {
    root.render(<DialogTable open={false} tick={1} />);
    vi.runAllTimers();
  });
  expect(hidden()).toBeNull();
  act(() => root.unmount());
});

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
