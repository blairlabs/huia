import { ConvexError } from "convex/values";

/** Message a Participant sees when their submission kept conflicting with others for the same Event, after every retry. */
export const WRITE_CONFLICT_MESSAGE =
  "Lots of people are registering right now, so we couldn't finish yours. Try again in a moment.";

/** Message a person sees when Convex kept refusing their submission because the deployment was writing too much, after every retry. */
export const WRITE_RATE_MESSAGE =
  "We're very busy right now, so we couldn't finish this. Try again in a moment.";

/** Longest one retried mutation keeps retrying: its last pause ends within this, and then one attempt runs. An Allowlist submission retries its two mutations separately, so a slow Allowlist check never uses up the Registration's retries. */
const WRITE_RETRY_LIMIT_MS = 4_000;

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

/** Returns the text of an error Convex itself raised. The app's own `ConvexError`s give an empty string, because their text can quote what a person or organiser typed. */
function convexErrorText(cause: unknown): string {
  if (cause instanceof ConvexError) return "";

  return cause instanceof Error ? cause.message : String(cause);
}

/** Report whether `cause` is Convex refusing a mutation because data it read or wrote kept changing under it, on every one of Convex's own retries. */
export function isWriteConflict(cause: unknown): boolean {
  const message = convexErrorText(cause);

  return (
    message.includes("OptimisticConcurrencyControlFailure") ||
    message.includes("changed while this mutation was being run")
  );
}

/**
 * Reports whether `cause` is Convex refusing to start a mutation because the deployment wrote more than it may in the last second, as a large import does.
 * The code Convex gives it, `TooManyWrites`, also means one mutation wrote too many documents, which a retry can't fix, so this matches the message.
 */
function isWriteRateRefusal(cause: unknown): boolean {
  return convexErrorText(cause).includes("Too many writes per second");
}

/**
 * Runs a mutation from an action, retrying it after a growing, jittered pause while Convex refuses it as a write conflict or because the deployment is writing too much, for up to `WRITE_RETRY_LIMIT_MS`.
 * Concurrent submissions for one Event conflict on its counts, and a large import uses up the deployment's writes for about a second. Convex retries both a few times at once, so a pause outlasts them.
 * Convex reports a conflict only for a mutation it did not commit, and checks the write rate before it runs a mutation, so a retry can't submit twice. Any other rejection, such as a timeout that may have committed, passes through unchanged and is not retried.
 *
 * @throws Rejects unchanged with the last refusal when time runs out, or with any other rejection of `run`.
 */
export async function retryRefusedMutation<T>(run: () => Promise<T>): Promise<T> {
  const lastRetryAt = Date.now() + WRITE_RETRY_LIMIT_MS;

  for (let pauseMs = FIRST_RETRY_PAUSE_MS; ; pauseMs *= 2) {
    try {
      return await run();
    } catch (cause) {
      if (!isWriteConflict(cause) && !isWriteRateRefusal(cause)) throw cause;

      const waitMs = pauseMs * (0.5 + jitter());

      if (Date.now() + waitMs > lastRetryAt) throw cause;

      await pause(waitMs);
    }
  }
}

/**
 * Runs `retryRefusedMutation` for a mutation someone is waiting on, and turns a last refusal into a message they can read.
 *
 * @throws {ConvexError} When time runs out, carrying `WRITE_CONFLICT_MESSAGE` or `WRITE_RATE_MESSAGE`, so the person sees a clear message instead of a generic failure.
 * @throws Rejects unchanged with any other rejection of `run`.
 */
export async function retryWriteConflicts<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await retryRefusedMutation(run);
  } catch (cause) {
    if (isWriteConflict(cause)) throw new ConvexError(WRITE_CONFLICT_MESSAGE);

    if (isWriteRateRefusal(cause)) throw new ConvexError(WRITE_RATE_MESSAGE);

    throw cause;
  }
}
