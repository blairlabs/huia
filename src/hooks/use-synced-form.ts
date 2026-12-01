import { useEffect, useEffectEvent, useRef } from "react";

type SyncableForm<T> = {
  reset: (values: T) => void;
  state: { isDefaultValue: boolean };
};

export type FormSyncState = "pristine" | "dirty" | "entity-changed";

export function formSyncState(isDefaultValue: boolean, entityChanged: boolean): FormSyncState {
  if (entityChanged) return "entity-changed";

  return isDefaultValue ? "pristine" : "dirty";
}

export function shouldResetForm(state: FormSyncState) {
  return state !== "dirty";
}

export function hasUnsavedChanges(state: { isDefaultValue: boolean }) {
  return formSyncState(state.isDefaultValue, false) === "dirty";
}

export function meetsDirtyRequirement(state: { isDefaultValue: boolean }, requireDirty: boolean) {
  return !requireDirty || hasUnsavedChanges(state);
}

export function resetIfUnedited<T>(
  form: { state: { values: T }; reset: (values: T) => void },
  submitted: T,
  next: T = submitted,
) {
  if (form.state.values === submitted) form.reset(next);
}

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
