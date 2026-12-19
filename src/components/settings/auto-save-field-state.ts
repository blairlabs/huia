import type { SaveResult } from "@/components/settings/auto-save-state";
import { appliedWithEffects } from "@/shared/state-machine";
import type { AppliedTransition } from "@/shared/state-machine";
import { casesHandled } from "@/shared/defects";

/** Equality and optional validation rules governing a field's auto-save state machine. */
export type FieldSaveRules<T> = {
  equals: (a: T, b: T) => boolean;
  validate?: (value: T) => string | undefined;
};

/** State for a field that stages edits locally and commits them when blurred or explicitly submitted. */
export type CommitOnBlurState<T> = {
  draft: T;
  synced: T;
  editing: boolean;
  error: string | undefined;
  submitted: { value: T } | null;
};

/** Events accepted by the commit-on-blur field state machine. */
export type CommitOnBlurEvent<T> =
  | { type: "server-value-changed"; value: T }
  | { type: "draft-changed"; value: T }
  | { type: "commit-requested"; draft: T; value: T }
  | { type: "save-settled"; result: SaveResult }
  | { type: "reverted" };

/** Side effect emitted when a commit-on-blur transition requests persisting a normalized value. */
export type CommitOnBlurEffect<T> = { type: "save"; value: T };

/** Transition result containing the next commit-on-blur state and any save effects to execute. */
export type CommitOnBlurTransition<T> = AppliedTransition<
  CommitOnBlurState<T>,
  never,
  CommitOnBlurEffect<T>
>;

/** Create the initial commit-on-blur state synchronized to the given server value. */
export function initialCommitOnBlurState<T>(value: T): CommitOnBlurState<T> {
  return { draft: value, synced: value, editing: false, error: undefined, submitted: null };
}

/** Advance the commit-on-blur state machine and emit a save effect only when a commit differs from both synced and last-submitted values and passes validation. */
export function transitionCommitOnBlur<T>(
  state: CommitOnBlurState<T>,
  event: CommitOnBlurEvent<T>,
  rules: FieldSaveRules<T>,
): CommitOnBlurTransition<T> {
  switch (event.type) {
    case "server-value-changed":
      if (rules.equals(state.synced, event.value)) return appliedWithEffects(state);

      return appliedWithEffects(
        state.editing
          ? { ...state, synced: event.value, submitted: null }
          : {
              ...state,
              synced: event.value,
              submitted: null,
              draft: event.value,
              error: undefined,
            },
      );
    case "draft-changed":
      return appliedWithEffects({ ...state, editing: true, draft: event.value });
    case "commit-requested":
      return commit(state, event, rules);
    case "save-settled":
      return appliedWithEffects(
        event.result.ok
          ? { ...state, error: undefined }
          : { ...state, submitted: null, error: event.result.message },
      );
    case "reverted":
      return appliedWithEffects({
        ...state,
        draft: state.synced,
        error: undefined,
        editing: false,
      });
    default:
      return casesHandled(event);
  }
}

function commit<T>(
  state: CommitOnBlurState<T>,
  { draft, value }: { draft: T; value: T },
  rules: FieldSaveRules<T>,
): CommitOnBlurTransition<T> {
  const settled = { ...state, editing: false, draft };

  if (rules.equals(value, state.synced)) {
    return appliedWithEffects({ ...settled, draft: state.synced, error: undefined });
  }

  const error = rules.validate?.(value);

  if (error) return appliedWithEffects({ ...settled, error });

  if (state.submitted && rules.equals(state.submitted.value, value)) {
    return appliedWithEffects(settled);
  }

  return appliedWithEffects({ ...settled, draft: value, submitted: { value } }, [
    { type: "save", value },
  ]);
}

/** State for a field that tracks monotonic edit versions to reconcile debounced saves with server updates. */
export type DebouncedSaveState<T> = {
  draft: T;
  synced: T;
  dirty: boolean;
  error: string | undefined;
  version: number;
};

/** Events accepted by the debounced-save field state machine. */
export type DebouncedSaveEvent<T> =
  | { type: "server-value-changed"; value: T }
  | { type: "draft-changed"; value: T }
  | { type: "save-settled"; version: number; result: SaveResult };

/** Side effect emitted when a valid draft change schedules a versioned debounced save. */
export type DebouncedSaveEffect<T> = { type: "save"; value: T; version: number };

/** Transition result containing the next debounced-save state and any versioned save effects to schedule. */
export type DebouncedSaveTransition<T> = AppliedTransition<
  DebouncedSaveState<T>,
  never,
  DebouncedSaveEffect<T>
>;

/** Create the initial clean debounced-save state synchronized to the given server value at version 0. */
export function initialDebouncedSaveState<T>(value: T): DebouncedSaveState<T> {
  return { draft: value, synced: value, dirty: false, error: undefined, version: 0 };
}

/** Advance the debounced-save state machine, suppressing save effects on validation errors and clearing dirty state only when the latest version settles successfully. */
export function transitionDebouncedSave<T>(
  state: DebouncedSaveState<T>,
  event: DebouncedSaveEvent<T>,
  rules: FieldSaveRules<T>,
): DebouncedSaveTransition<T> {
  switch (event.type) {
    case "server-value-changed":
      if (rules.equals(state.synced, event.value)) return appliedWithEffects(state);

      return appliedWithEffects(
        state.dirty
          ? { ...state, synced: event.value }
          : { ...state, synced: event.value, draft: event.value },
      );
    case "draft-changed": {
      const error = rules.validate?.(event.value);
      const version = state.version + 1;
      const next = { ...state, draft: event.value, dirty: true, error, version };

      return appliedWithEffects(next, error ? [] : [{ type: "save", value: event.value, version }]);
    }

    case "save-settled":
      return appliedWithEffects(
        event.version === state.version && event.result.ok ? { ...state, dirty: false } : state,
      );
    default:
      return casesHandled(event);
  }
}
