import { shouldNeverHappen } from "@/shared/defects";

/**
 * Splits items into contiguous arrays of at most `size` elements.
 *
 * @throws {Error} If the caller supplies a chunk size that is not a positive integer.
 */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) {
    shouldNeverHappen("Chunk size must be a positive integer");
  }

  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

/** Sequentially runs `fetchChunk` over `chunk(items, size)` batches and returns the flattened results in order. */
export async function fetchInChunks<T, R>(
  items: readonly T[],
  size: number,
  fetchChunk: (batch: T[]) => Promise<R[]>,
): Promise<R[]> {
  const results: R[] = [];

  for (const batch of chunk(items, size)) {
    results.push(...(await fetchChunk(batch)));
  }

  return results;
}
