import { Button } from "@/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { displayedPageCount } from "@/components/data-table/displayed-page-count";
import { describeTableCount, type DataTableCount } from "@/components/data-table/table-count";

export type DataTablePage = {
  pageNumber: number;
  pageCount: number | null;
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
};

export function DataTableFooter({ count, page }: { count?: DataTableCount; page?: DataTablePage }) {
  const countText = count ? describeTableCount(count) : null;

  if (countText === null && page === undefined) return null;

  const shownPageCount = page ? displayedPageCount(page) : null;

  return (
    <Pagination className="flex-col-reverse gap-y-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
      {countText === null ? null : (
        <Text variant="muted" className="tabular-nums">
          {countText}
        </Text>
      )}
      {page === undefined ? null : (
        <Row gap={3} className="w-full justify-between sm:w-auto">
          <Text variant="muted" className="tabular-nums">
            {shownPageCount === null
              ? `Page ${page.pageNumber}`
              : `Page ${page.pageNumber} of ${shownPageCount}`}
          </Text>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                render={
                  <Button
                    variant="outline"
                    disabled={!page.canPrevious}
                    onClick={page.onPrevious}
                  />
                }
              />
            </PaginationItem>
            <PaginationItem>
              <PaginationNext
                render={<Button variant="outline" disabled={!page.canNext} onClick={page.onNext} />}
              />
            </PaginationItem>
          </PaginationContent>
        </Row>
      )}
    </Pagination>
  );
}
