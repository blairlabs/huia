import { useState } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import type { Id, TableNames } from "@/convex/_generated/dataModel";
import { asId } from "@/lib/ids";

export function useCrossPageSelection<T extends TableNames>() {
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const selectedIds = Object.keys(rowSelection).map((id) => asId<T>(id));

  return {
    rowSelection,
    onRowSelectionChange: setRowSelection,
    selectedIds,
    selectedCount: selectedIds.length,
    clearSelection: () => setRowSelection({}),
    setSelectedIds: (ids: readonly Id<T>[]) =>
      setRowSelection(Object.fromEntries(ids.map((id) => [id, true as const]))),
  };
}
