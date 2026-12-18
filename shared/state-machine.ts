/** The resulting state with any field updates and ordered effects for the caller to apply. */
export type AppliedTransition<TState, TFields = never, TEffect = never> = {
  outcome: "applied";
  state: TState;
  fields?: TFields;
  effects?: readonly TEffect[];
};

/** A no-op that returns the current state with no field updates or effects. */
export type IgnoredTransition<TState> = { outcome: "ignored"; state: TState };

/** A refusal with a typed reason whose resulting state may still reflect the failed attempt. */
export type RejectedTransition<TState, TReason extends string = string> = {
  outcome: "rejected";
  state: TState;
  reason: TReason;
};

/** A transition decision whose outcome distinguishes work to apply, a no-op, and a refusal. */
export type TransitionResult<
  TState,
  TFields = never,
  TEffect = never,
  TReason extends string = string,
> =
  | AppliedTransition<TState, TFields, TEffect>
  | IgnoredTransition<TState>
  | RejectedTransition<TState, TReason>;

/** Record a successful transition without writing fields or running effects; callers handle those separately when supplied. */
export function applied<TState>(state: TState): AppliedTransition<TState>;
export function applied<TState, TFields>(
  state: TState,
  fields: TFields,
): AppliedTransition<TState, TFields>;
export function applied<TState, TFields, TEffect>(
  state: TState,
  fields: TFields,
  effects: readonly TEffect[],
): AppliedTransition<TState, TFields, TEffect>;
export function applied<TState, TFields = never, TEffect = never>(
  state: TState,
  fields?: TFields,
  effects?: readonly TEffect[],
): AppliedTransition<TState, TFields, TEffect> {
  if (fields === undefined && effects === undefined) return { outcome: "applied", state };

  return { outcome: "applied", state, fields, effects };
}

/** Record a successful transition with effects but no field updates, defaulting to an empty effect list. */
export function appliedWithEffects<TState, TEffect>(
  state: TState,
  effects: readonly TEffect[] = [],
): AppliedTransition<TState, never, TEffect> {
  return { outcome: "applied", state, effects };
}

/** Keep the supplied state when an event needs no action, without treating it as a refusal. */
export function ignored<TState>(state: TState): IgnoredTransition<TState> {
  return { outcome: "ignored", state };
}

/** Return a refusal as data, preserving the supplied state and reason for the caller to handle. */
export function rejected<TState, TReason extends string = string>(
  state: TState,
  reason: TReason,
): RejectedTransition<TState, TReason> {
  return { outcome: "rejected", state, reason };
}
