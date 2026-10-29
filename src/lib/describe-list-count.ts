import type { CappedList } from "@/convex/lib/cappedList";

type ListNoun = { singular: string; plural: string };

type ListCount = Pick<CappedList<unknown>, "rows" | "total" | "truncated">;

function nounFor(count: number, noun: ListNoun): string {
  return count === 1 ? noun.singular : noun.plural;
}

export function describeListCount(list: ListCount, noun: ListNoun): string {
  const count = list.total ?? list.rows.length;

  if (!list.truncated) return `${count} ${nounFor(count, noun)}`;

  if (list.total === null) return `Showing the first ${list.rows.length} ${noun.plural}`;

  return `Showing ${list.rows.length} of ${count} ${noun.plural}`;
}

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
