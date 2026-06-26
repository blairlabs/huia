import { type Column } from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowUp01Icon, SortingAZ02Icon } from "@hugeicons/core-free-icons";

export function SortableHeader<TData>({
  label,
  column,
}: {
  label: string;
  column: Column<TData, unknown>;
}) {
  const sorted = column.getIsSorted();
  const icon =
    sorted === "asc" ? ArrowUp01Icon : sorted === "desc" ? ArrowDown01Icon : SortingAZ02Icon;
  return (
    <button
      type="button"
      className="-ml-2 inline-flex h-7 items-center gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] font-medium hover:bg-muted hover:text-foreground"
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      {label}
      <HugeiconsIcon icon={icon} size={14} />
    </button>
  );
}
