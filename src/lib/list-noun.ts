export type ListNoun = { singular: string; plural: string };

export function nounForCount(count: number, noun: ListNoun): string {
  return count === 1 ? noun.singular : noun.plural;
}
