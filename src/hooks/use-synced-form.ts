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
 * normalised server values back into the inputs — but only when the user hasn't
 * edited during the in-flight mutation. `submitted` is the snapshot passed to
 * `onSubmit`; TanStack gives `state.values` a new reference on any edit, so an
 * unchanged reference means no edits raced the save. When the user did edit, the
 * reset is skipped, leaving those edits dirty (and safe from a sync overwrite)
 * for the next save. Pass `next` to reset to canonical values instead.
 */
export function resetIfUnedited<T>(
  form: { state: { values: T }; reset: (values: T) => void },
  submitted: T,
  next: T = submitted,
) {
  if (form.state.values === submitted) form.reset(next);
}

/**
 * Keeps an in-place edit form in sync with reactive server data.
 *
 * Resets the form to a fresh `buildDraft()` when the edited entity changes, or
 * when the server snapshot changes while the user has no unsaved edits. The
 * latter is what lets server-normalised values flow back into the inputs after
 * a save — trimmed text, slugified URLs, prices formatted to two decimals —
 * instead of the form keeping whatever the user typed.
 *
 * Uses value-based {@link hasUnsavedChanges} (`!isDefaultValue`), not TanStack's
 * history-based `isDirty`, so reverting a field to its default counts as clean.
 *
 * @param signature A value that changes whenever the server data does
 *   (typically the document's `updatedAt`).
 * @param entityId Identity of the edited entity; a change forces a reset even
 *   when the form has unsaved edits, so switching entities never shows stale edits.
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
