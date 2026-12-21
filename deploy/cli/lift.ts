import { Effect } from "effect";
import type { Result } from "effect";

/**
 * Lifts a helper that returns a `Result` into one that returns an `Effect`, so setup steps can `yield*` it.
 *
 * Remove a helper's lift when its module moves onto Effect services.
 *
 * @returns A function that succeeds with the helper's success and fails with its failure.
 */
export function liftResult<Args extends readonly unknown[], A, E>(
  helper: (...args: Args) => Result.Result<A, E>,
): (...args: Args) => Effect.Effect<A, E> {
  return (...args) => Effect.suspend(() => Effect.fromResult(helper(...args)));
}

/**
 * Lifts an async helper that resolves to a `Result` into one that returns an `Effect`.
 *
 * Remove a helper's lift when its module moves onto Effect services.
 *
 * @returns A function that succeeds with the helper's success and fails with its failure; a rejection is a defect, as the helper rejects only for defects.
 */
export function liftAsyncResult<Args extends readonly unknown[], A, E>(
  helper: (...args: Args) => Promise<Result.Result<A, E>>,
): (...args: Args) => Effect.Effect<A, E> {
  return (...args) =>
    Effect.flatMap(
      Effect.promise(async () => await helper(...args)),
      Effect.fromResult,
    );
}
