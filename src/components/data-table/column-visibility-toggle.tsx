import type { RowData, Table } from "@tanstack/react-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { ViewIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuPopup,
  MenuGroupLabel,
  MenuGroup,
  MenuTrigger,
} from "@/components/ui/menu";

export function ColumnVisibilityToggle<TData extends RowData>({
  table,
}: {
  table: Table<DataTableFeatures, TData>;
}) {
  const toggleableColumns = table.getAllColumns().filter((col) => col.getCanHide());
  const hasToggleableColumns = toggleableColumns.length > 0;

  if (!hasToggleableColumns) return null;

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="outline" size="sm">
            <HugeiconsIcon icon={ViewIcon} size={14} />
            Columns
          </Button>
        }
      />
      <MenuPopup align="end">
        <MenuGroup>
          <MenuGroupLabel>Toggle columns</MenuGroupLabel>
          {toggleableColumns.map((column) => (
            <MenuCheckboxItem
              key={column.id}
              checked={column.getIsVisible()}
              onCheckedChange={(checked) => column.toggleVisibility(checked)}
            >
              {column.columnDef.meta?.label ?? column.id}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
