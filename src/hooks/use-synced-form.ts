import { useEffect, useEffectEvent, useRef } from "react";

type SyncableForm<T> = {
  reset: (values: T) => void;
  state: { isDefaultValue: boolean };
};

/** True when current values differ from defaultValues (RHF-style dirty). */
export function hasUnsavedChanges(state: { isDefaultValue: boolean }) {
  return !state.isDefaultValue;
}

export function meetsDirtyRequirement(state: { isDefaultValue: boolean }, requireDirty: boolean) {
  return !requireDirty || hasUnsavedChanges(state);
}

/**
 * After a save, clear the form's dirty state so {@link useSyncedForm} can pull
 * normalised server values back, but only when no edit raced the in-flight
 * mutation: TanStack gives `state.values` a new reference on any edit.
 * Pass `next` to reset to canonical values instead.
 */
export function resetIfUnedited<T>(
  form: { state: { values: T }; reset: (values: T) => void },
  submitted: T,
  next: T = submitted,
) {
  if (form.state.values === submitted) form.reset(next);
}

/**
 * Keeps an edit form in sync with server data: resets to a fresh `buildDraft()`
 * when the entity or snapshot changes with no unsaved edits.
 * @param signature Changes whenever the server data does (usually `updatedAt`).
 * @param entityId Forces a reset, even with unsaved edits, when the entity changes.
 */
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

    // Syncs the form with its saved entity when the entity or its signature changes.
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler
    if (entityChanged || !hasUnsavedChanges(form.state)) {
      // Syncs the form with its saved entity when the entity or its signature changes.
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent
      form.reset(buildDraftForReset());
    }
    // buildDraft is read through an effect event so it can close over fresh props
    // without re-running this effect on every render.
    // eslint-disable-next-line react/exhaustive-effect-dependencies -- form is a stable handle; buildDraft is read through an effect event.
  }, [signature, entityId, form]);
}
