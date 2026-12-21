import { Deferred, Effect, Exit } from "effect";

/**
 * Memoizes a keyed load: concurrent callers share one in-flight load per key, a success is kept for
 * later callers, and a failure or defect is evicted so the next call retries. Each load runs in a
 * detached fiber, so interrupting one caller does not cancel the load the others wait on.
 *
 * @returns A function that loads `key` once, or fails as the shared load failed.
 */
export function memoizeSuccesses<A, E>(
  load: (key: string) => Effect.Effect<A, E>,
): (key: string) => Effect.Effect<A, E> {
  const loads = new Map<string, Deferred.Deferred<A, E>>();

  return (key) =>
    Effect.suspend(() => {
      const cached = loads.get(key);

      if (cached) return Deferred.await(cached);

      const deferred = Deferred.makeUnsafe<A, E>();
      loads.set(key, deferred);

      return Effect.suspend(() => load(key)).pipe(
        Effect.onExit((exit) => {
          if (Exit.isFailure(exit)) loads.delete(key);

          return Deferred.done(deferred, exit);
        }),
        Effect.forkDetach,
        Effect.andThen(Deferred.await(deferred)),
      );
    });
}
