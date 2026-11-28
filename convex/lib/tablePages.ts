import { ConvexError } from "convex/values";
import type { PaginationOptions, PaginationResult } from "convex/server";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

const SEARCHABLE_TERM = /[\p{L}\p{N}]/u;

export function personSearchText(name: string, email: string, extra?: string): string {
  return extra ? `${name} ${email} ${extra}` : `${name} ${email}`;
}

export function personIndexFields(name: string, email: string, extra?: string) {
  return { nameSortKey: name.toLowerCase(), searchText: personSearchText(name, email, extra) };
}

export function assertTablePageSize(paginationOpts: PaginationOptions): void {
  if (paginationOpts.numItems > TABLE_PAGE_SIZE) {
    throw new ConvexError(`Cannot load more than ${TABLE_PAGE_SIZE} rows at once`);
  }
}

export function searchableTerm(term: string): string | null {
  const search = term.trim();

  return SEARCHABLE_TERM.test(search) ? search : null;
}

export function emptyPage<T>(): PaginationResult<T> {
  return { page: [], isDone: true, continueCursor: "" };
}

export async function paginateToExactEnd<T>(
  paginate: (paginationOpts: PaginationOptions) => Promise<PaginationResult<T>>,
  paginationOpts: PaginationOptions,
): Promise<PaginationResult<T>> {
  const result = await paginate(paginationOpts);

  if (result.isDone) return result;

  const next = await paginate({ numItems: 1, cursor: result.continueCursor });

  return next.page.length === 0 ? { ...result, isDone: true } : result;
}
