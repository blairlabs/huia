/**
 * Compute the total page count to display, returning `null` when unknown, otherwise `pageCount`
 * raised to at least `pageNumber`, or `pageNumber + 1` when `canNext` indicates another page exists.
 */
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
