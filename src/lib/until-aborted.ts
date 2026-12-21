import { Effect } from "effect";

/**
 * Waits until `signal` aborts, completing at once when it already has. Race a client workflow
 * against it so a React effect's cleanup can interrupt the workflow.
 */
export function untilAborted(signal: AbortSignal): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    const onAbort = () => resume(Effect.void);

    if (signal.aborted) return onAbort();

    signal.addEventListener("abort", onAbort, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", onAbort));
  });
}
