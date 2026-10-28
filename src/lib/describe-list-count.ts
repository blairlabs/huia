import type { CappedList } from "@/convex/lib/cappedList";

type ListNoun = { singular: string; plural: string };

type ListCount = Pick<CappedList<unknown>, "rows" | "total" | "truncated">;

function nounFor(count: number, noun: ListNoun): string {
  return count === 1 ? noun.singular : noun.plural;
}

/**
 * Header text for a bounded list, so a capped page never reads as the whole
 * list. Truncated with a known total gives "Showing 500 of 812 registrations";
 * truncated without one gives "Showing the first 500 registrations".
 */
export function describeListCount(list: ListCount, noun: ListNoun): string {
  const count = list.total ?? list.rows.length;

  if (!list.truncated) return `${count} ${nounFor(count, noun)}`;

  if (list.total === null) return `Showing the first ${list.rows.length} ${noun.plural}`;

  return `Showing ${list.rows.length} of ${count} ${noun.plural}`;
}

/**
 * Count text for a filtered view of a bounded list. A capped page can only
 * search the rows it loaded, so the text names that page instead of calling it
 * the whole list. Show `describeListCount` alongside it for the real total.
 */
export function describeFilteredListCount(
  list: ListCount,
  matched: number,
  noun: ListNoun,
): string {
  if (!list.truncated) {
    return `Showing ${matched} of ${list.rows.length} ${nounFor(list.rows.length, noun)}`;
  }

  const total = list.total === null ? "" : ` (${list.total} in total)`;

  return `Showing ${matched} matching ${nounFor(matched, noun)} from the first ${list.rows.length}${total}`;
}
