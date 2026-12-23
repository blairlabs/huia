import { shouldNeverHappen } from "@/shared/defects";

/**
 * Return the item at `index` of a list a test expects to be long enough.
 *
 * @throws {Error} When the list has no item there, so the test fails naming the index and the list's length.
 */
export function itemAt<T>(items: readonly T[], index: number): NonNullable<T> {
  return (
    items[index] ??
    shouldNeverHappen(`Expected an item at index ${index} of a list of ${items.length}`)
  );
}
