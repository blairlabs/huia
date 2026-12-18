/** State tracking a search input's typed value alongside the last term written to and observed from the URL. */
export type SearchTermSync = {
  typedTerm: string;
  writtenTerm: string | undefined;
  seenTerm: string | undefined;
};

/** Next {@link SearchTermSync} state and whether the URL term changed externally rather than from local input. */
export type SearchTermSyncResult = { sync: SearchTermSync; changedElsewhere: boolean };

/** Creates initial {@link SearchTermSync} state seeded from the current URL search term (`""` for the input when `undefined`). */
export function initialSearchTermSync(urlTerm: string | undefined): SearchTermSync {
  return { typedTerm: urlTerm ?? "", writtenTerm: urlTerm, seenTerm: urlTerm };
}

/** Reconciles local search input sync state with a new `urlTerm`, ignoring echoes of `writtenTerm` and resetting when the URL changed externally. */
export function syncSearchTermWithUrl(
  sync: SearchTermSync,
  urlTerm: string | undefined,
): SearchTermSyncResult {
  if (urlTerm === sync.seenTerm) return { sync, changedElsewhere: false };

  if (urlTerm === sync.writtenTerm) {
    return { sync: { ...sync, seenTerm: urlTerm }, changedElsewhere: false };
  }

  return { sync: initialSearchTermSync(urlTerm), changedElsewhere: true };
}
