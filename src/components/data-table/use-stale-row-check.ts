import { useEffect, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { sameDataTableRowInputs } from "@/components/data-table/data-table-row-inputs";
import type { DataTableRowInputs } from "@/components/data-table/data-table-row-inputs";
import { shouldNeverHappen } from "@/shared/defects";

/** One `DataTable`'s record of its mounted rows, which of them rendered in the current commit, and skipped rows. */
export type StaleRowTracker = {
  /**
   * Records that a row rendered `inputs` into `element` in this commit. Call it from the row's layout effect and return
   * its cleanup, which forgets the row.
   */
  readonly rowRendered: (
    inputs: DataTableRowInputs,
    element: HTMLTableRowElement | null,
  ) => () => void;
  /** Runs after each `DataTable` commit, once the effects of the rows and their cells have run. */
  readonly afterCommit: () => void;
  /** Cancels a check that has not started, when the table unmounts. */
  readonly cancel: () => void;
  readonly subscribe: (listener: () => void) => () => void;
  /** Changes when every row must render again. */
  readonly version: () => number;
};

/** What `DataTable` passes its rows: the tracker they report to, and a token that changes to re-render them all. */
export type StaleRowCheck = { tracker: StaleRowTracker; token: number };

type RenderedRow = { inputs: DataTableRowInputs; element: HTMLTableRowElement };

type RowSnapshot = { inputs: DataTableRowInputs; markup: readonly string[] };

/**
 * Returns each cell's markup without `aria-hidden="true"`, which Base UI sets on elements outside an open modal dialog.
 * Nothing on them tells it from one a cell renders, so the check misses a cell whose only stale markup is that attribute.
 */
function cellMarkup(row: HTMLTableRowElement): readonly string[] {
  return Array.from(row.cells, (cell) => cell.innerHTML.replaceAll(' aria-hidden="true"', ""));
}

function verifySkippedRow(id: string, snapshot: RowSnapshot, row: RenderedRow) {
  if (!sameDataTableRowInputs(snapshot.inputs, row.inputs)) return;

  const before = snapshot.markup;
  const after = cellMarkup(row.element);
  const changed = after.findIndex((markup, index) => markup !== before[index]);

  if (changed === -1 && after.length === before.length) return;

  shouldNeverHappen(
    `DataTable skipped row ${id}, but rendering it again changed cell ${changed + 1}. A cell in that column reads a value that is not a row input (a ref, module state, table state or table options): pass it through the column definitions, row data or context.`,
  );
}

function createTracker(): StaleRowTracker {
  const rows = new Map<string, RenderedRow>();
  const skipped = new Set<string>();
  const rendered = new Set<string>();
  const listeners = new Set<() => void>();
  let verifying: Map<string, RowSnapshot> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let version = 0;

  function renderSkippedRows() {
    verifying = new Map();

    for (const id of skipped) {
      const row = rows.get(id);

      if (row) verifying.set(id, { inputs: row.inputs, markup: cellMarkup(row.element) });
    }

    skipped.clear();
    version += 1;

    flushSync(() => {
      for (const listener of listeners) listener();
    });
  }

  return {
    rowRendered: (inputs, element) => {
      const { id } = inputs.row;

      if (element) rows.set(id, { inputs, element });
      rendered.add(id);

      return () => {
        rows.delete(id);
        skipped.delete(id);
      };
    },
    afterCommit: () => {
      const before = verifying;

      verifying = null;

      for (const id of rows.keys()) {
        if (!rendered.has(id)) skipped.add(id);
      }

      rendered.clear();

      for (const [id, snapshot] of before ?? []) {
        const row = rows.get(id);

        if (row) verifySkippedRow(id, snapshot, row);
      }

      clearTimeout(timer);

      if (skipped.size > 0) timer = setTimeout(renderSkippedRows);
    },
    cancel: () => clearTimeout(timer),
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
  };
}

/**
 * Proves in development that `DataTable`'s row skipping never shows a stale cell. In a task after a commit that skipped
 * rows, it snapshots their cells' markup, re-renders every row once (`token` changes, which no row skips), and throws if
 * a skipped row's markup changed: one of its cells read something that is not a row input, such as a ref, module state,
 * table state or `table.options`. Context updates, and state a cell sets for itself such as a closing menu, reach
 * skipped rows before the snapshot, and a row whose inputs change during the check is left out, so none of them trip it.
 * When not `enabled`, as in production, it does nothing and `token` stays 0.
 *
 * @throws {Error} A defect, from an effect, when rendering a skipped row again changes its markup.
 */
export function useStaleRowCheck({ enabled }: { enabled: boolean }): StaleRowCheck {
  const [tracker] = useState(createTracker);
  const token = useSyncExternalStore(tracker.subscribe, tracker.version, tracker.version);

  // oxlint-disable-next-line @nkzw/require-use-effect-arguments -- every commit must be checked
  useEffect(() => {
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- `enabled` is a build constant, not an event
    if (enabled) tracker.afterCommit();
  });

  useEffect(() => tracker.cancel, [tracker]);

  return { tracker, token };
}
