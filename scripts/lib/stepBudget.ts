const GiB = 1024 ** 3;

/** Compute default worker concurrency from `cores` and `availableBytes`, capped at half the cores and 1 per 6 GiB (minimum 1). */
export function defaultConcurrency(cores: number, availableBytes: number): number {
  return Math.max(1, Math.min(Math.floor(cores / 2), Math.floor(availableBytes / (6 * GiB))));
}

/** Read a positive safe integer from `process.env[name]`, returning `fallback` when unset or empty and throwing on invalid values. */
export function positiveIntegerFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];

  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);

  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a whole number of 1 or more, not "${raw}".`);
  }

  return value;
}

/** Run `run` over `items` with at most `limit` concurrent workers, preserving input order in the returned array. */
export async function runLimited<T, R>(
  items: ReadonlyArray<T>,
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;

  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await run(items[index]);
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

  return results;
}
