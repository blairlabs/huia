import { Effect } from "effect";
import { isUserFacingConvexError } from "@/lib/errors";

/**
 * Runs a Convex call from a client Effect program.
 *
 * @returns The call's value, or fails with `onRefused(cause)` when Convex refuses the call with a
 * user-facing error. Any other rejection is a defect.
 */
export function tryConvexCall<A, E>(
  call: () => Promise<A>,
  onRefused: (cause: unknown) => E,
): Effect.Effect<A, E> {
  return Effect.tryPromise({ try: call, catch: (cause) => cause }).pipe(
    Effect.catch((cause) =>
      isUserFacingConvexError(cause) ? Effect.fail(onRefused(cause)) : Effect.die(cause),
    ),
  );
}
