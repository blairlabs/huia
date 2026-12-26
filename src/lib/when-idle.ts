/**
 * Runs `callback` when the browser is idle, or after `timeoutMs` at the latest; where
 * `requestIdleCallback` is missing, runs it on the next macrotask.
 *
 * @returns A function that cancels the callback if it has not run yet.
 */
export function whenIdle(callback: () => void, timeoutMs: number): () => void {
  if ("requestIdleCallback" in window) {
    const id = requestIdleCallback(callback, { timeout: timeoutMs });

    return () => cancelIdleCallback(id);
  }

  const id = setTimeout(callback);

  return () => clearTimeout(id);
}
