import type { CappedList } from "@/convex/lib/cappedList";

type ListNoun = { singular: string; plural: string };

/**
 * Header text for a bounded list, so a capped page never reads as the whole
 * list. Truncated with a known total gives "Showing 500 of 812 registrations";
 * truncated without one gives "Showing the first 500 registrations".
 */
export function describeListCount(
  list: Pick<CappedList<unknown>, "rows" | "total" | "truncated">,
  noun: ListNoun,
): string {
  const count = list.total ?? list.rows.length;

  if (!list.truncated) return `${count} ${count === 1 ? noun.singular : noun.plural}`;

  if (list.total === null) return `Showing the first ${list.rows.length} ${noun.plural}`;

  return `Showing ${list.rows.length} of ${count} ${noun.plural}`;
}
