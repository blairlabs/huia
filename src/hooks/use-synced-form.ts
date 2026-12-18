import { useEffect, useEffectEvent, useRef } from "react";

type SyncableForm<T> = {
  reset: (values: T) => void;
  state: { isDefaultValue: boolean };
};

/** Whether a form still matches its loaded values, has unsaved user edits, or switched to a different record. */
export type FormSyncState = "pristine" | "dirty" | "entity-changed";

/** Classifies a form's sync state, treating a switched record as taking precedence over local edits. */
export function formSyncState(isDefaultValue: boolean, entityChanged: boolean): FormSyncState {
  if (entityChanged) return "entity-changed";

  return isDefaultValue ? "pristine" : "dirty";
}

/** Reports whether incoming server state should reset the form: always after a record switch, otherwise only when it has no unsaved edits. */
export function shouldResetForm(state: FormSyncState) {
  return state !== "dirty";
}

/** Reports whether the form currently differs from its default baseline values. */
export function hasUnsavedChanges(state: { isDefaultValue: boolean }) {
  return formSyncState(state.isDefaultValue, false) === "dirty";
}

/** Checks whether a submit action may proceed given whether unsaved edits are required. */
export function meetsDirtyRequirement(state: { isDefaultValue: boolean }, requireDirty: boolean) {
  return !requireDirty || hasUnsavedChanges(state);
}

/** Resets the form to `next` (defaulting to `submitted`) only if the user has not edited values since submission. */
export function resetIfUnedited<T>(
  form: { state: { values: T }; reset: (values: T) => void },
  submitted: T,
  next: T = submitted,
) {
  if (form.state.values === submitted) form.reset(next);
}

/** Keeps a TanStack Form synchronised with a live-query entity, resetting on record switches (discarding any edits) or unedited updates, and keeping dirty edits on the same record. */
export function useSyncedForm<T>(
  form: SyncableForm<T>,
  signature: string | number | undefined,
  entityId: string,
  buildDraft: () => T,
) {
  const entityRef = useRef(entityId);
  const buildDraftForReset = useEffectEvent(buildDraft);

  useEffect(() => {
    const entityChanged = entityRef.current !== entityId;
    entityRef.current = entityId;

    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- The saved entity arrives from a live query, so the reset has no event handler to hook.
    if (shouldResetForm(formSyncState(form.state.isDefaultValue, entityChanged))) {
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- The saved entity is the parent's value, not local state.
      form.reset(buildDraftForReset());
    }
    // eslint-disable-next-line react/exhaustive-effect-dependencies -- signature is the saved entity's version; it deliberately re-runs the sync, and form is a stable handle read through an effect event.
  }, [signature, entityId, form]);
}
