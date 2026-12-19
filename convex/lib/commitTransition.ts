import { Data, Result } from "effect";
import type {
  AppliedTransition,
  IgnoredTransition,
  TransitionResult,
} from "@/shared/state-machine";

/** Failure returned when a state machine refuses an event, carrying the machine's rejection reason. */
export class TransitionRejectedError extends Data.TaggedError("TransitionRejectedError")<{
  readonly operation: "commitTransition";
  readonly reason: string;
  readonly message: string;
}> {}

/** A transition that `commitTransition` applied or ignored. */
export type CommittedTransition<TState, TFields = never, TEffect = never> =
  | AppliedTransition<TState, TFields, TEffect>
  | IgnoredTransition<TState>;

/**
 * Commits a `TransitionResult`, returning early on `"ignored"` and otherwise persisting non-empty `fields` with `write` before running `effects` in order.
 *
 * @returns `TransitionRejectedError` without writing or running effects when the transition is `"rejected"`.
 */
export async function commitTransition<
  TState,
  TFields extends object,
  TEffect,
  TReason extends string,
>(
  transition: TransitionResult<TState, TFields, TEffect, TReason>,
  write: (fields: TFields) => Promise<void>,
  runEffect: (effect: TEffect) => Promise<void> = async () => {},
): Promise<Result.Result<CommittedTransition<TState, TFields, TEffect>, TransitionRejectedError>> {
  if (transition.outcome === "rejected") {
    return Result.fail(
      new TransitionRejectedError({
        operation: "commitTransition",
        reason: transition.reason,
        message: `The state machine refused the event and nothing was written: ${transition.reason}. Check the current state before sending this event again.`,
      }),
    );
  }

  if (transition.outcome === "ignored") return Result.succeed(transition);

  if (transition.fields !== undefined && Object.keys(transition.fields).length > 0) {
    await write(transition.fields);
  }

  for (const effect of transition.effects ?? []) await runEffect(effect);

  return Result.succeed(transition);
}
