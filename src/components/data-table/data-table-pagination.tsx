import { Button } from "@/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Text } from "@/components/text";
import { displayedPageCount } from "@/components/data-table/displayed-page-count";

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
  const shownPageCount = displayedPageCount({ pageNumber, pageCount, canNext });

  return (
    <Pagination className="justify-between">
      <Text variant="muted" className="tabular-nums">
        {shownPageCount === null ? `Page ${pageNumber}` : `Page ${pageNumber} of ${shownPageCount}`}
      </Text>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            render={<Button variant="outline" disabled={!canPrevious} onClick={onPrevious} />}
          />
        </PaginationItem>
        <PaginationItem>
          <PaginationNext
            render={<Button variant="outline" disabled={!canNext} onClick={onNext} />}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
