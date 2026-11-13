export type AppliedTransition<TState, TFields = never, TEffect = never> = {
  outcome: "applied";
  state: TState;
  fields?: TFields;
  effects?: readonly TEffect[];
};

export type IgnoredTransition<TState> = { outcome: "ignored"; state: TState };

export type RejectedTransition<TState, TReason extends string = string> = {
  outcome: "rejected";
  state: TState;
  reason: TReason;
};

export type TransitionResult<
  TState,
  TFields = never,
  TEffect = never,
  TReason extends string = string,
> =
  | AppliedTransition<TState, TFields, TEffect>
  | IgnoredTransition<TState>
  | RejectedTransition<TState, TReason>;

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

export function appliedWithEffects<TState, TEffect>(
  state: TState,
  effects: readonly TEffect[] = [],
): AppliedTransition<TState, never, TEffect> {
  return { outcome: "applied", state, effects };
}

export function ignored<TState>(state: TState): IgnoredTransition<TState> {
  return { outcome: "ignored", state };
}

export function rejected<TState, TReason extends string = string>(
  state: TState,
  reason: TReason,
): RejectedTransition<TState, TReason> {
  return { outcome: "rejected", state, reason };
}
