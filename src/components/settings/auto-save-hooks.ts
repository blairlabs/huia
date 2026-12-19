import { useEffect, useRef, useState } from "react";
import { useAutoSave } from "@/components/settings/auto-save-state";
import type { SaveCompletion } from "@/components/settings/auto-save-state";
import {
  initialCommitOnBlurState,
  initialDebouncedSaveState,
  transitionCommitOnBlur,
  transitionDebouncedSave,
} from "@/components/settings/auto-save-field-state";

const DEBOUNCED_SAVE_MS = 700;

/** Shared options configuring persistence, fallback error copy, validation, and value equality for auto-save field hooks. */
export type FieldSaveOptions<T> = {
  onSave: (value: T) => SaveCompletion;
  errorLabel: string;
  validate?: (value: T) => string | undefined;
  equals?: (a: T, b: T) => boolean;
};

function sameValue<T>(a: T, b: T) {
  return Object.is(a, b);
}

/** Manage draft, inline error, commit, and revert state for a field that validates and saves via auto-save on blur (applying optional normalization before save). */
export function useCommitOnBlur<T>(
  value: T,
  {
    onSave,
    errorLabel,
    validate,
    equals = sameValue,
    normalize,
  }: FieldSaveOptions<T> & {
    normalize?: (value: T) => T;
  },
) {
  const save = useAutoSave();
  const rules = { equals, validate };
  const [state, setState] = useState(() => initialCommitOnBlurState(value));

  if (!equals(state.synced, value)) {
    setState(transitionCommitOnBlur(state, { type: "server-value-changed", value }, rules).state);
  }

  async function commit(next: T = state.draft) {
    const transition = transitionCommitOnBlur(
      state,
      { type: "commit-requested", draft: next, value: normalize ? normalize(next) : next },
      rules,
    );

    setState(transition.state);

    for (const effect of transition.effects ?? []) {
      const result = await save(() => onSave(effect.value), { errorLabel, inlineError: true });

      setState(
        (current) => transitionCommitOnBlur(current, { type: "save-settled", result }, rules).state,
      );
    }
  }

  return {
    draft: state.draft,
    error: state.error,
    change: (next: T) =>
      setState(
        (current) =>
          transitionCommitOnBlur(current, { type: "draft-changed", value: next }, rules).state,
      ),
    commit,
    revert: () =>
      setState((current) => transitionCommitOnBlur(current, { type: "reverted" }, rules).state),
  };
}

/** Manage draft and validation state for a field whose valid edits trigger a debounced auto-save and flush on unmount. */
export function useDebouncedSave<T>(
  value: T,
  { onSave, errorLabel, validate, equals = sameValue }: FieldSaveOptions<T>,
) {
  const save = useAutoSave();
  const rules = { equals, validate };
  const [state, setState] = useState(() => initialDebouncedSaveState(value));
  const timerRef = useRef<number | undefined>(undefined);
  const flushRef = useRef<(() => void) | undefined>(undefined);

  if (!equals(state.synced, value)) {
    setState(transitionDebouncedSave(state, { type: "server-value-changed", value }, rules).state);
  }

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      flushRef.current?.();
    },
    [],
  );

  function change(next: T) {
    const transition = transitionDebouncedSave(
      state,
      { type: "draft-changed", value: next },
      rules,
    );

    setState(transition.state);
    window.clearTimeout(timerRef.current);
    flushRef.current = undefined;

    for (const effect of transition.effects ?? []) {
      const flush = () => {
        flushRef.current = undefined;
        void (async () => {
          const result = await save(() => onSave(effect.value), { errorLabel });

          setState(
            (current) =>
              transitionDebouncedSave(
                current,
                { type: "save-settled", version: effect.version, result },
                rules,
              ).state,
          );
        })();
      };

      flushRef.current = flush;
      timerRef.current = window.setTimeout(flush, DEBOUNCED_SAVE_MS);
    }
  }

  return { draft: state.draft, error: state.error, change };
}

/** Manage optimistic UI state for immediate-save controls, showing the pending value until the save settles and falling back to the server value. */
export function useOptimisticSave<T>(value: T, { onSave, errorLabel }: FieldSaveOptions<T>) {
  const save = useAutoSave();
  const [optimistic, setOptimistic] = useState<{ value: T } | null>(null);

  async function change(next: T) {
    setOptimistic({ value: next });
    await save(() => onSave(next), { errorLabel });
    setOptimistic(null);
  }

  return { current: optimistic ? optimistic.value : value, change };
}
