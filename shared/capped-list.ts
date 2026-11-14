import { LIST_LIMIT } from "@/shared/limits";

export type CappedList<T> = {
  rows: T[];
  total: number | null;
  truncated: boolean;
};

export const CAPPED_LIST_READ_LIMIT = LIST_LIMIT + 1;

export function toCappedList<T>(overRead: T[], total?: number): CappedList<T> {
  const truncated = overRead.length > LIST_LIMIT;
  const rows = truncated ? overRead.slice(0, LIST_LIMIT) : overRead;

  return { rows, total: truncated ? (total ?? null) : rows.length, truncated };
}
