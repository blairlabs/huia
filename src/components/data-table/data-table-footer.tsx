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
import { describeTableCount } from "@/components/data-table/table-count";
import type { DataTableCount } from "@/components/data-table/table-count";

/** Pagination state and navigation callbacks consumed by `DataTableFooter`. */
export type DataTablePage = {
  pageNumber: number;
  pageCount: number | null;
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
};

/** Data table footer rendering the formatted row count summary and optional page controls; returns `null` if neither `count` nor `page` is provided. */
export function DataTableFooter({ count, page }: { count?: DataTableCount; page?: DataTablePage }) {
  const countText = count ? describeTableCount(count) : null;

  if (page === undefined)
    return countText === null ? null : (
      <Text variant="muted" className="py-1 tabular-nums">
        {countText}
      </Text>
    );

  const shownPageCount = displayedPageCount(page);

  return (
    <Pagination className="flex-col-reverse gap-y-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
      {countText === null ? null : (
        <Text variant="muted" className="tabular-nums">
          {countText}
        </Text>
      )}
      <Row gap={3} className="w-full justify-between sm:ml-auto sm:w-auto">
        <Text variant="muted" className="tabular-nums">
          {shownPageCount === null
            ? `Page ${page.pageNumber}`
            : `Page ${page.pageNumber} of ${shownPageCount}`}
        </Text>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              render={
                <Button variant="outline" disabled={!page.canPrevious} onClick={page.onPrevious} />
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
    </Pagination>
  );
}
