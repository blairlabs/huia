import { nounForCount, type ListNoun } from "@/lib/list-noun";

export type DataTableCount = {
  rowsShown: number;
  rowsMatched?: number;
  rowsTotal: number | null;
  noun: ListNoun;
};

export function describeTableCount({
  rowsShown,
  rowsMatched = rowsShown,
  rowsTotal,
  noun,
}: DataTableCount): string | null {
  if (rowsTotal === null) return null;

  const filtering = rowsMatched < rowsTotal;
  const paginating = rowsShown < rowsMatched;

  if (!filtering && !paginating) return null;

  const numerator = filtering ? rowsMatched : rowsShown;

  return `Showing ${numerator} of ${rowsTotal} ${nounForCount(rowsTotal, noun)}`;
}
