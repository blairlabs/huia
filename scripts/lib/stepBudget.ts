const GiB = 1024 ** 3;

/** Compute default worker concurrency from `cores` and `availableBytes`, capped at half the cores and 1 per 6 GiB (minimum 1). */
export function defaultConcurrency(cores: number, availableBytes: number): number {
  return Math.max(1, Math.min(Math.floor(cores / 2), Math.floor(availableBytes / (6 * GiB))));
}
