import { ConvexError } from "convex/values";
import type { TransitionResult } from "@/shared/state-machine";

/**
 * Commits a `TransitionResult` by rejecting on `"rejected"`, returning early on `"ignored"`,
 * and otherwise persisting non-empty `fields` with `write` before running `effects` in order.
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
): Promise<TransitionResult<TState, TFields, TEffect, TReason>> {
  if (transition.outcome === "rejected") throw new ConvexError(transition.reason);

  if (transition.outcome === "ignored") return transition;

  if (transition.fields !== undefined && Object.keys(transition.fields).length > 0) {
    await write(transition.fields);
  }

  for (const effect of transition.effects ?? []) await runEffect(effect);

  return transition;
}
