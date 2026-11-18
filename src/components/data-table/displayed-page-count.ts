export function displayedPageCount({
  pageNumber,
  pageCount,
  canNext,
}: {
  pageNumber: number;
  pageCount: number | null;
  canNext: boolean;
}): number | null {
  return pageCount === null ? null : Math.max(pageCount, pageNumber + (canNext ? 1 : 0));
}
