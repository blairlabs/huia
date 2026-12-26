import { useState } from "react";
import { useHydrated } from "@tanstack/react-router";

/** A Rolling QR code sent with the page, and how long after its issue a scan still accepts it. */
export type StreamedRollingQr = { readonly payload: string; readonly scannableForMs: number };

/** The first Rolling QR code of a Ticket page, which a server render streams; `undefined` for a page the browser rendered itself. */
export type PageRollingQr = Promise<StreamedRollingQr | undefined> | undefined;

/**
 * Hands `pageQr` only to the mount that hydrates the page. A later mount, such as one after an undone
 * Check-in or a return to the page, would show a code that has since expired.
 */
export function usePageRollingQr(pageQr: PageRollingQr): PageRollingQr {
  const hydrated = useHydrated();
  const [firstQr] = useState(hydrated ? undefined : pageQr);

  return firstQr;
}
