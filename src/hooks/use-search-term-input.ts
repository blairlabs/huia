import { useState } from "react";
import { useDebouncer } from "@tanstack/react-pacer/debouncer";
import { initialSearchTermSync, syncSearchTermWithUrl } from "@/lib/search-term-sync";

const SEARCH_DEBOUNCE_MS = 250;

/** Manages a search input synchronised with `urlTerm`, debouncing trimmed updates (`undefined` when blank) to `onTermChange` and cancelling pending writes when `urlTerm` changes externally. */
export function useSearchTermInput(
  urlTerm: string | undefined,
  onTermChange: (term: string | undefined) => void,
) {
  const [sync, setSync] = useState(() => initialSearchTermSync(urlTerm));

  const writer = useDebouncer(
    (term: string) => {
      const next = term || undefined;

      setSync((current) => ({ ...current, writtenTerm: next }));
      onTermChange(next);
    },
    { wait: SEARCH_DEBOUNCE_MS },
  );

  const synced = syncSearchTermWithUrl(sync, urlTerm);

  if (synced.sync !== sync) {
    if (synced.changedElsewhere) writer.cancel();
    setSync(synced.sync);
  }

  return {
    typedTerm: synced.sync.typedTerm,
    searching: synced.sync.typedTerm.trim() !== "" || (urlTerm?.trim() ?? "") !== "",
    onInputChange: (value: string) => {
      setSync((current) => ({ ...current, typedTerm: value }));
      writer.maybeExecute(value.trim());
    },
  };
}
