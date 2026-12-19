import { nounForCount } from "@/lib/list-noun";
import type { ListNoun } from "@/lib/list-noun";

/** Row count inputs for `describeTableCount`, supporting known totals (`rowsTotal`), unknown totals (`null`), and capped queries (`cappedRows`). */
export type DataTableCount = {
  rowsShown: number;
  rowsMatched?: number;
  rowsTotal: number | null;
  cappedRows?: number;
  noun: ListNoun;
};

/** Format a human-readable row count summary (e.g. `"12 items"`, `"Showing 5 of 12 items"`, or capped `"Showing the first N items"`). */
export function describeTableCount({
  rowsShown,
  rowsMatched = rowsShown,
  rowsTotal,
  cappedRows,
  noun,
}: DataTableCount): string {
  if (rowsTotal === null) {
    if (cappedRows === undefined) return `Showing ${rowsShown} ${nounForCount(rowsShown, noun)}`;

    const nounPlural = nounForCount(cappedRows, noun);

    return rowsMatched < cappedRows
      ? `Showing ${rowsMatched} of the first ${cappedRows} ${nounPlural}`
      : `Showing the first ${cappedRows} ${nounPlural}`;
  }

  const filtering = rowsMatched < rowsTotal;
  const paginating = rowsShown < rowsMatched;

  if (!filtering && !paginating) return `${rowsTotal} ${nounForCount(rowsTotal, noun)}`;

  const numerator = filtering ? rowsMatched : rowsShown;

  return `Showing ${numerator} of ${rowsTotal} ${nounForCount(rowsTotal, noun)}`;
}
