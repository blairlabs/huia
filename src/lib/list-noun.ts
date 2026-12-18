/** Singular and plural display labels for count-based list headings and summaries. */
export type ListNoun = { singular: string; plural: string };

/** Returns `noun.singular` when `count` is `1` and `noun.plural` for all other counts. */
export function nounForCount(count: number, noun: ListNoun): string {
  return count === 1 ? noun.singular : noun.plural;
}
