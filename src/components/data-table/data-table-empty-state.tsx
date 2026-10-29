import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export function DataTableEmptyState({
  isEmpty,
  emptyTitle,
  emptyDescription,
  noMatchTitle,
  noMatchDescription,
}: {
  isEmpty: boolean;
  emptyTitle: string;
  emptyDescription: string;
  noMatchTitle: string;
  noMatchDescription: string;
}) {
  return (
    <Empty className="py-8">
      <EmptyHeader>
        <EmptyTitle>{isEmpty ? emptyTitle : noMatchTitle}</EmptyTitle>
        <EmptyDescription>{isEmpty ? emptyDescription : noMatchDescription}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
