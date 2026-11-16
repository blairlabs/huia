import type { Column, RowData } from "@tanstack/react-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowUpDownIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";

const SORT_ICONS = { asc: ChevronUpIcon, desc: ChevronDownIcon, unsorted: ArrowUpDownIcon };

export function SortableHeader<TData extends RowData>({
  label,
  column,
}: {
  label: string;
  column: Column<DataTableFeatures, TData>;
}) {
  const sorted = column.getIsSorted();

  const SortIcon = SORT_ICONS[sorted || "unsorted"];

  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn(
        "-ms-2.5 gap-1 text-sm leading-none hover:text-foreground",
        sorted ? "text-foreground" : "text-muted-foreground",
      )}
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      {label}
      <SortIcon className="size-3.5" />
    </Button>
  );
}
