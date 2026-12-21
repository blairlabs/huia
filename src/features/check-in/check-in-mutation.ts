import { Data, Effect } from "effect";

/** Expected failure when a check-in Convex mutation rejects; `cause` carries the rejection for the caller's toast or dialog. */
export class CheckInMutationFailed extends Data.TaggedError("CheckInMutationFailed")<{
  readonly operation: "checkIn" | "undoCheckIn" | "setActiveSession";
  readonly cause: unknown;
}> {}

/**
 * Runs a check-in Convex mutation as a client Effect program.
 *
 * @returns The mutation's value, or fails with `CheckInMutationFailed` for any rejection, whether
 * Convex refused the call or the request failed.
 */
export function checkInMutation<A>(
  operation: CheckInMutationFailed["operation"],
  call: () => Promise<A>,
): Effect.Effect<A, CheckInMutationFailed> {
  return Effect.tryPromise({
    try: call,
    catch: (cause) => new CheckInMutationFailed({ operation, cause }),
  });
}
