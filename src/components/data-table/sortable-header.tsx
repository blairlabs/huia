import type { Column, RowData } from "@tanstack/react-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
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
    <button
      type="button"
      className="-ml-2 inline-flex h-7 items-center gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] font-medium hover:bg-muted hover:text-foreground"
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      {label}
      <SortIcon size={14} />
    </button>
  );
}
