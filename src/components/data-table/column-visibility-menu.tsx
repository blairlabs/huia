import type { Column, RowData } from "@tanstack/react-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { EyeIcon } from "lucide-react";
import {
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
} from "@/components/ui/menu";

/** Menu submenu of checkboxes toggling visibility for each column, labelled by `meta.label` or `column.id`. */
export function ColumnVisibilityMenu<TData extends RowData>({
  columns,
}: {
  columns: Column<DataTableFeatures, TData>[];
}) {
  return (
    <MenuSub>
      <MenuSubTrigger>
        <EyeIcon />
        Columns
      </MenuSubTrigger>
      <MenuSubPopup className="max-w-56">
        <MenuGroup>
          <MenuGroupLabel>Toggle columns</MenuGroupLabel>
          {columns.map((column) => (
            <MenuCheckboxItem
              key={column.id}
              checked={column.getIsVisible()}
              onCheckedChange={(checked) => column.toggleVisibility(checked)}
              className="break-words"
            >
              {column.columnDef.meta?.label ?? column.id}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
      </MenuSubPopup>
    </MenuSub>
  );
}
