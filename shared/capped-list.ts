import { LIST_LIMIT } from "@/shared/limits";

/** A bounded list whose total is null only when rows were truncated and no exact count was supplied. */
export type CappedList<T> = {
  rows: T[];
  total: number | null;
  truncated: boolean;
};

/** Read one row beyond the returned list cap to detect truncation without counting. */
export const CAPPED_LIST_READ_LIMIT = LIST_LIMIT + 1;

/** Trim the overread to the list cap; fetch `CAPPED_LIST_READ_LIMIT` rows to detect truncation and use the supplied total. */
export function toCappedList<T>(overRead: T[], total?: number): CappedList<T> {
  const truncated = overRead.length > LIST_LIMIT;
  const rows = truncated ? overRead.slice(0, LIST_LIMIT) : overRead;

  return { rows, total: truncated ? (total ?? null) : rows.length, truncated };
}
