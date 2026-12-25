import { useCallback, useState } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import type { Id, TableNames } from "@/convex/_generated/dataModel";
import { asId } from "@/shared/ids";

/** Manage TanStack Table `RowSelectionState` keyed by Convex document IDs (`Id<T>`) across paginated pages, exposing `deselect`, `clearSelection`, and `setSelectedIds`. */
export function useCrossPageSelection<T extends TableNames>() {
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const selectedIds = Object.keys(rowSelection).map((id) => asId<T>(id));

  const deselect = useCallback((id: Id<T>) => {
    setRowSelection((current) => {
      if (!Object.hasOwn(current, id)) return current;

      const { [id]: _removed, ...rest } = current;

      return rest;
    });
  }, []);

  return {
    rowSelection,
    onRowSelectionChange: setRowSelection,
    selectedIds,
    selectedCount: selectedIds.length,
    deselect,
    clearSelection: () => setRowSelection({}),
    setSelectedIds: (ids: readonly Id<T>[]) =>
      setRowSelection(Object.fromEntries(ids.map((id) => [id, true as const]))),
  };
}
