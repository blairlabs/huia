import { Data, Effect } from "effect";
import type { PaginationOptions, PaginationResult } from "convex/server";
import { chunk } from "@/lib/chunk";
import { tryConvexCall } from "@/lib/convex-refusal";

/** Expected failure when Convex refuses a page or batch of an export with a user-facing error. */
export class ExportFetchRefused extends Data.TaggedError("ExportFetchRefused")<{
  readonly operation: "fetchExportPages" | "fetchExportBatches";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Fetches one page of a paginated Convex query for an export. */
export type ExportPageFetcher<T> = (
  paginationOpts: Pick<PaginationOptions, "numItems" | "cursor">,
) => Promise<PaginationResult<T>>;

function refused(operation: ExportFetchRefused["operation"], cause: unknown) {
  return new ExportFetchRefused({
    operation,
    message: `Convex refused ${operation} while fetching rows to export`,
    cause,
  });
}

/**
 * Fetches every page of `fetchPage`, `pageSize` rows at a time, handing each page to `onPage` in
 * order before fetching the next.
 *
 * @returns Success after the last page, or fails with `ExportFetchRefused` when Convex refuses a
 * page with a user-facing error. Any other rejection is a defect.
 */
export const fetchExportPages = Effect.fnUntraced(function* <T>(
  fetchPage: ExportPageFetcher<T>,
  pageSize: number,
  onPage: (page: T[]) => void,
): Effect.fn.Return<void, ExportFetchRefused> {
  let next: Pick<PaginationOptions, "numItems" | "cursor"> | null = {
    numItems: pageSize,
    cursor: null,
  };

  while (next !== null) {
    const options = next;

    const result: PaginationResult<T> = yield* tryConvexCall(
      () => fetchPage(options),
      (cause) => refused("fetchExportPages", cause),
    );

    onPage(result.page);
    next = result.isDone ? null : { numItems: pageSize, cursor: result.continueCursor };
  }
});

/**
 * Fetches `fetchBatch` over `chunk(items, size)` one batch at a time.
 *
 * @returns The flattened results in order, or fails with `ExportFetchRefused` when Convex refuses a
 * batch with a user-facing error. Any other rejection is a defect.
 */
export const fetchExportBatches = Effect.fnUntraced(function* <T, R>(
  items: readonly T[],
  size: number,
  fetchBatch: (batch: T[]) => Promise<R[]>,
): Effect.fn.Return<R[], ExportFetchRefused> {
  const results: R[] = [];

  for (const batch of chunk(items, size)) {
    results.push(
      ...(yield* tryConvexCall(
        () => fetchBatch(batch),
        (cause) => refused("fetchExportBatches", cause),
      )),
    );
  }

  return results;
});
