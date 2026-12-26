import { ConvexError } from "convex/values";

/** Message a Participant sees when their submission kept conflicting with others for the same Event, after every retry. */
export const WRITE_CONFLICT_MESSAGE =
  "Lots of people are registering right now, so we couldn't finish yours. Try again in a moment.";

/** Longest one `retryWriteConflicts` call keeps retrying: its last pause ends within this, and then one attempt runs. An Allowlist submission makes two calls, so a slow Allowlist check never uses up the Registration's retries. */
const WRITE_CONFLICT_RETRY_LIMIT_MS = 4_000;

/** Pause before the first retry, before jitter; each later pause doubles. Convex has already retried the mutation a few times by then. */
const FIRST_RETRY_PAUSE_MS = 100;

async function pause(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Return a uniform draw in [0, 1) to spread retries of concurrent submissions apart. */
function jitter(): number {
  return (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) / 2 ** 32;
}

/** Report whether `cause` is Convex refusing a mutation because data it read or wrote kept changing under it, on every one of Convex's own retries. */
export function isWriteConflict(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause);

  return (
    message.includes("OptimisticConcurrencyControlFailure") ||
    message.includes("changed while this mutation was being run")
  );
}

/**
 * Run a mutation from an action, retrying it after a growing, jittered pause while Convex refuses it as a write conflict, for up to `WRITE_CONFLICT_RETRY_LIMIT_MS`.
 * Concurrent submissions for one Event conflict on its counts; Convex retries them at once, so a burst can exhaust those retries, and a pause spreads them out.
 * Convex reports a conflict only for a mutation it did not commit, so a retry can't submit twice. Any other rejection, such as a timeout that may have committed, passes through unchanged and is not retried.
 *
 * @throws {ConvexError} When time runs out, carrying `WRITE_CONFLICT_MESSAGE`, so the Participant sees a clear message instead of a generic failure.
 * @throws Rejects unchanged with any other rejection of `run`.
 */
export async function retryWriteConflicts<T>(run: () => Promise<T>): Promise<T> {
  const lastRetryAt = Date.now() + WRITE_CONFLICT_RETRY_LIMIT_MS;

  for (let pauseMs = FIRST_RETRY_PAUSE_MS; ; pauseMs *= 2) {
    try {
      return await run();
    } catch (cause) {
      if (!isWriteConflict(cause)) throw cause;

      const waitMs = pauseMs * (0.5 + jitter());

      if (Date.now() + waitMs > lastRetryAt) throw new ConvexError(WRITE_CONFLICT_MESSAGE);

      await pause(waitMs);
    }
  }
}
