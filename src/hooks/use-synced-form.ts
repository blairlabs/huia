import { useEffect, useEffectEvent, useRef } from "react";

type SyncableForm<T> = {
  reset: (values: T) => void;
  state: { isDefaultValue: boolean };
};

export function hasUnsavedChanges(state: { isDefaultValue: boolean }) {
  return !state.isDefaultValue;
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

    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- Syncing with the saved entity is an external-system effect.
    if (entityChanged || !hasUnsavedChanges(form.state)) {
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- The saved entity is the parent's value, not local state.
      form.reset(buildDraftForReset());
    }
    // eslint-disable-next-line react/exhaustive-effect-dependencies -- form is a stable handle; buildDraft is read through an effect event.
  }, [signature, entityId, form]);
}
