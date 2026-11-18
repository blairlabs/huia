export type SearchTermSync = {
  typedTerm: string;
  writtenTerm: string | undefined;
  seenTerm: string | undefined;
};

export type SearchTermSyncResult = { sync: SearchTermSync; changedElsewhere: boolean };

export function initialSearchTermSync(urlTerm: string | undefined): SearchTermSync {
  return { typedTerm: urlTerm ?? "", writtenTerm: urlTerm, seenTerm: urlTerm };
}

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
