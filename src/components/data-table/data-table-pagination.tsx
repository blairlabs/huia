import { Button } from "@/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Text } from "@/components/text";

export function DataTablePagination({
  pageNumber,
  pageCount,
  canPrevious,
  canNext,
  onPrevious,
  onNext,
}: {
  pageNumber: number;
  pageCount: number | null;
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const onLastPage = pageCount !== null && pageNumber >= pageCount;

  return (
    <Pagination className="justify-between">
      <Text variant="muted" className="tabular-nums">
        {pageCount === null ? `Page ${pageNumber}` : `Page ${pageNumber} of ${pageCount}`}
      </Text>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            render={<Button variant="outline" disabled={!canPrevious} onClick={onPrevious} />}
          />
        </PaginationItem>
        <PaginationItem>
          <PaginationNext
            render={<Button variant="outline" disabled={!canNext || onLastPage} onClick={onNext} />}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
