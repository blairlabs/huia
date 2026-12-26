import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { shouldNeverHappen } from "@/shared/defects";

/** One `DataTable`'s record of its mounted rows, which of them rendered in the current commit, and skipped rows. */
export type StaleRowTracker = {
  /**
   * Records that the row `id` rendered into `element` in this commit. Call it from the row's layout effect and return
   * its cleanup, which forgets the row.
   */
  readonly rowRendered: (id: string, element: HTMLTableRowElement | null) => () => void;
  /** Runs after each `DataTable` commit, once the rows' layout effects have run. */
  readonly afterCommit: () => void;
  readonly subscribe: (listener: () => void) => () => void;
  /** Changes when every row must render again. */
  readonly version: () => number;
};

/** What `DataTable` passes its rows: the tracker they report to, and a token that changes to re-render them all. */
export type StaleRowCheck = { tracker: StaleRowTracker; token: number };

function cellMarkup(row: HTMLTableRowElement): readonly string[] {
  return Array.from(row.cells, (cell) => cell.innerHTML);
}

function verifySkippedRow(id: string, before: readonly string[], row: HTMLTableRowElement) {
  const after = cellMarkup(row);
  const changed = after.findIndex((markup, index) => markup !== before[index]);

  if (changed === -1 && after.length === before.length) return;

  shouldNeverHappen(
    `DataTable skipped row ${id}, but rendering it again changed cell ${changed + 1}. A cell in that column reads a value that is not a row input (a ref, module state or table options): pass it through the column definitions, row data, table state or context.`,
  );
}

function createTracker(): StaleRowTracker {
  const rows = new Map<string, HTMLTableRowElement>();
  const rendered = new Set<string>();
  const listeners = new Set<() => void>();
  let skipped: Map<string, readonly string[]> | null = null;
  let version = 0;

  return {
    rowRendered: (id, element) => {
      if (element) rows.set(id, element);
      rendered.add(id);

      return () => {
        rows.delete(id);
      };
    },
    afterCommit: () => {
      const verifying = skipped;

      skipped = null;

      if (verifying) {
        for (const [id, before] of verifying) {
          const row = rows.get(id);

          if (row) verifySkippedRow(id, before, row);
        }
      } else {
        const unrendered = [...rows].filter(([id]) => !rendered.has(id));

        if (unrendered.length > 0) {
          skipped = new Map(unrendered.map(([id, row]) => [id, cellMarkup(row)]));
          version += 1;

          for (const listener of listeners) listener();
        }
      }

      rendered.clear();
    },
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
 * Proves in development that `DataTable`'s row skipping never shows a stale cell. After a commit that skipped rows, it
 * snapshots their cells' markup, re-renders every row once (`token` changes, which no row skips), and throws if a
 * skipped row's markup changed: one of its cells read something that is not a row input, such as a ref, module state
 * or `table.options`. Context updates reach skipped rows before the snapshot, so they never trip it. When not `enabled`,
 * as in production, it does nothing and `token` stays 0.
 *
 * @throws {Error} A defect, from the layout effect, when rendering a skipped row again changes its markup.
 */
export function useStaleRowCheck({ enabled }: { enabled: boolean }): StaleRowCheck {
  const [tracker] = useState(createTracker);
  const token = useSyncExternalStore(tracker.subscribe, tracker.version, tracker.version);

  useLayoutEffect(() => {
    if (enabled) tracker.afterCommit();
  });

  return { tracker, token };
}
