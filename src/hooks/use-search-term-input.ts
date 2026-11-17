import { useState } from "react";
import { useDebouncedCallback } from "@tanstack/react-pacer/debouncer";

const SEARCH_DEBOUNCE_MS = 250;

export function useSearchTermInput(
  urlTerm: string | undefined,
  onTermChange: (term: string | undefined) => void,
) {
  const [typedTerm, setTypedTerm] = useState(urlTerm ?? "");
  const [writtenTerm, setWrittenTerm] = useState(urlTerm);
  const [seenTerm, setSeenTerm] = useState(urlTerm);

  if (urlTerm !== seenTerm) {
    setSeenTerm(urlTerm);

    if (urlTerm !== writtenTerm) {
      setWrittenTerm(urlTerm);
      setTypedTerm(urlTerm ?? "");
    }
  }

  const writeTerm = useDebouncedCallback(
    (term: string) => {
      const next = term || undefined;

      setWrittenTerm(next);
      onTermChange(next);
    },
    { wait: SEARCH_DEBOUNCE_MS },
  );

  return {
    typedTerm,
    searching: typedTerm.trim() !== "" || (urlTerm?.trim() ?? "") !== "",
    onInputChange: (value: string) => {
      setTypedTerm(value);
      writeTerm(value.trim());
    },
  };
}
