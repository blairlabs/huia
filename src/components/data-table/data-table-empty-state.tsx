import { SearchIcon, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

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
