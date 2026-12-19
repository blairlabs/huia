import { SearchIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

/** Empty state switching between `emptyTitle`/`emptyDescription` with `icon` when `isEmpty` is true and search-no-match copy otherwise. */
export function DataTableEmptyState({
  icon,
  isEmpty,
  emptyTitle,
  emptyDescription,
  noMatchTitle,
  noMatchDescription,
}: {
  icon: LucideIcon;
  isEmpty: boolean;
  emptyTitle: string;
  emptyDescription: string;
  noMatchTitle: string;
  noMatchDescription: string;
}) {
  return (
    <EmptyState
      icon={isEmpty ? icon : SearchIcon}
      title={isEmpty ? emptyTitle : noMatchTitle}
      description={isEmpty ? emptyDescription : noMatchDescription}
    />
  );
}
