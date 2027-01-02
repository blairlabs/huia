import type { Column, RowData } from "@tanstack/react-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ArrowUpDownIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";

const SORT_ICONS = { asc: ChevronUpIcon, desc: ChevronDownIcon, unsorted: ArrowUpDownIcon };

/** Column header button that toggles TanStack Table sorting direction, or disables sorting with a tooltip when the table's `sortDisabledReason` meta gives a reason. */
export function SortableHeader<TData extends RowData>({
  label,
  column,
}: {
  label: string;
  column: Column<DataTableFeatures, TData>;
}) {
  const sorted = column.getIsSorted();
  const disabledReason = column.table.options.meta?.sortDisabledReason?.(column.id);

  const SortIcon = SORT_ICONS[sorted || "unsorted"];

  const button = (
    <Button
      variant="ghost"
      size="sm"
      disabled={disabledReason !== undefined}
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

  if (disabledReason === undefined) return button;

  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
      <TooltipPopup>{disabledReason}</TooltipPopup>
    </Tooltip>
  );
}
