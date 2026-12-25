import { Cause, Effect, Exit } from "effect";
import type { Result } from "effect";
import { reportUnexpectedError } from "@/lib/error-tracking";

/**
 * Runs a client workflow and hands its outcome to React as a `Result`: an expected failure from the
 * program's error channel resolves as `Result.fail`. Call it from event handlers and effects, never
 * during render. The program brings its own dependencies, such as the `ConvexReactClient` from
 * `useConvex()`, so it needs no services.
 *
 * @returns The program's success or expected failure.
 * @throws {unknown} A defect or interruption, after passing it to `report`, by default `reportUnexpectedError`. A
 * defect rejects with the value the program died with, so a caller's boundary still sees the
 * original error.
 */
export async function runClientEffect<A, E>(
  program: Effect.Effect<A, E>,
  report: (cause: unknown) => void = reportUnexpectedError,
): Promise<Result.Result<A, E>> {
  const exit = await Effect.runPromiseExit(Effect.result(program));

  if (Exit.isSuccess(exit)) return exit.value;

  const defect = Cause.squash(exit.cause);

  report(defect);

  throw defect;
}

/** Completes when `signal` aborts, at once if it already has; race a client workflow against it to stop the workflow on abort. */
export function untilAborted(signal: AbortSignal): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    const onAbort = () => resume(Effect.void);

    if (signal.aborted) return onAbort();

    signal.addEventListener("abort", onAbort, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", onAbort));
  });
}
