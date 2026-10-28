import { LIST_LIMIT } from "./limits";

/**
 * A bounded organiser list. `rows` holds at most LIST_LIMIT entries; callers
 * render `total` and `truncated` so a capped page never poses as the whole
 * list.
 */
export type CappedList<T> = {
  rows: T[];
  /** True number of rows, or null when the query cannot count past the cap. */
  total: number | null;
  /** True when more rows exist than `rows` holds. */
  truncated: boolean;
};

/**
 * How many rows to read for a capped list: one past the cap, so a full page
 * proves that more rows exist. Reading exactly the cap cannot tell a complete
 * list from a truncated one.
 */
export const CAPPED_LIST_READ_LIMIT = LIST_LIMIT + 1;

/**
 * Trims an over-read page to LIST_LIMIT rows. Pass `total` when a denormalised
 * counter knows the true size; a truncated list without one reports null.
 */
export function toCappedList<T>(overRead: T[], total?: number): CappedList<T> {
  const truncated = overRead.length > LIST_LIMIT;
  const rows = truncated ? overRead.slice(0, LIST_LIMIT) : overRead;

  return { rows, total: truncated ? (total ?? null) : rows.length, truncated };
}
