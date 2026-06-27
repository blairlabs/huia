import { useEffect, useRef } from "react";

type SyncableForm<T> = {
  reset: (values: T) => void;
  state: { isDirty: boolean };
};

/**
 * Keeps an in-place edit form in sync with reactive server data.
 *
 * Resets the form to a fresh `buildDraft()` when the edited entity changes, or
 * when the server snapshot changes while the user has no unsaved edits. The
 * latter is what lets server-normalised values flow back into the inputs after
 * a save — trimmed text, slugified URLs, prices formatted to two decimals —
 * instead of the form keeping whatever the user typed.
 *
 * @param signature A value that changes whenever the server data does
 *   (typically the document's `updatedAt`).
 * @param entityId Identity of the edited entity; a change forces a reset even
 *   when the form is dirty, so switching entities never shows stale edits.
 */
export function useSyncedForm<T>(
  form: SyncableForm<T>,
  signature: unknown,
  entityId: string,
  buildDraft: () => T,
) {
  const buildDraftRef = useRef(buildDraft);
  buildDraftRef.current = buildDraft;
  const entityRef = useRef(entityId);

  useEffect(() => {
    const entityChanged = entityRef.current !== entityId;
    entityRef.current = entityId;
    if (entityChanged || !form.state.isDirty) {
      form.reset(buildDraftRef.current());
    }
    // buildDraft is read through a ref so it can close over fresh props without
    // re-running this effect on every render.
  }, [signature, entityId, form]);
}
