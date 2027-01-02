import { ConvexError } from "convex/values";
import type { PaginationOptions, PaginationResult } from "convex/server";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

const SEARCHABLE_TERM = /[\p{L}\p{N}]/u;

/** Write accented letters one way, because Convex search treats a letter with a separate accent as a different word. */
export function searchableText(text: string): string {
  return text.normalize("NFC");
}

/** Concatenate a person's name, email, and optional extra text into a single searchable string. */
export function personSearchText(name: string, email: string, extra?: string): string {
  return searchableText(extra ? `${name} ${email} ${extra}` : `${name} ${email}`);
}

/** Build the lowercase `nameSortKey` and combined `searchText` index fields for a Participant or Waitlist Entry. */
export function personIndexFields(name: string, email: string, extra?: string) {
  return { nameSortKey: name.toLowerCase(), searchText: personSearchText(name, email, extra) };
}

/** Reject pagination requests whose `numItems` exceeds `TABLE_PAGE_SIZE` with a `ConvexError`. */
export function assertTablePageSize(paginationOpts: PaginationOptions): void {
  if (paginationOpts.numItems > TABLE_PAGE_SIZE) {
    throw new ConvexError(
      `Cannot load more than ${TABLE_PAGE_SIZE} rows at once. Request ${TABLE_PAGE_SIZE} rows or fewer.`,
    );
  }
}

/** Trim a search query, write it as `searchableText` does and return it only if it contains at least one Unicode letter or digit, otherwise null. */
export function searchableTerm(term: string): string | null {
  const search = searchableText(term.trim());

  return SEARCHABLE_TERM.test(search) ? search : null;
}

/** Return a completed empty `PaginationResult` with no rows and an empty continuation cursor. */
export function emptyPage<T>(): PaginationResult<T> {
  return { page: [], isDone: true, continueCursor: "" };
}

/** Run a paginated query and probe one extra item when `isDone` is false so an empty remainder marks `isDone` true immediately. */
export async function paginateToExactEnd<T>(
  paginate: (paginationOpts: PaginationOptions) => Promise<PaginationResult<T>>,
  paginationOpts: PaginationOptions,
): Promise<PaginationResult<T>> {
  const result = await paginate(paginationOpts);

  if (result.isDone) return result;

  const next = await paginate({ numItems: 1, cursor: result.continueCursor });

  return next.page.length === 0 ? { ...result, isDone: true } : result;
}
