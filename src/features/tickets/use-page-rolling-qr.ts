import { useCallback, useState } from "react";
import { useHydrated } from "@tanstack/react-router";

/** A Rolling QR code sent with the page, and how long after its issue a scan still accepts it. */
export type StreamedRollingQr = { readonly payload: string; readonly scannableForMs: number };

/** The first Rolling QR code of a Ticket page, which a server render streams; `undefined` for a page the browser rendered itself. */
export type PageRollingQr = Promise<StreamedRollingQr | undefined> | undefined;

/**
 * Hands `pageQr` only to the mount that hydrates the page, and only until `dropFirstQr`, which the
 * mount calls once the browser has asked for a code itself. A later mount, such as one after an
 * undone Check-in or a return to the page, or a later wait for a code would show one that has since
 * expired.
 */
export function usePageRollingQr(pageQr: PageRollingQr) {
  const hydrated = useHydrated();
  const [firstQr, setFirstQr] = useState(hydrated ? undefined : pageQr);
  const dropFirstQr = useCallback(() => setFirstQr(undefined), []);

  return { firstQr, dropFirstQr };
}
