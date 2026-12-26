import { useState } from "react";
import { useHydrated } from "@tanstack/react-router";

/** The first Rolling QR code of a Ticket page, which a server render streams; `undefined` for a page the browser rendered itself. */
export type PageRollingQr = Promise<string | undefined> | undefined;

/**
 * Hands `pageQr` only to the mount that hydrates the page. A later mount, such as one after an undone
 * Check-in or a return to the page, would show a code that has since expired.
 */
export function usePageRollingQr(pageQr: PageRollingQr): PageRollingQr {
  const hydrated = useHydrated();
  const [firstQr] = useState(hydrated ? undefined : pageQr);

  return firstQr;
}
