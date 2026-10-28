import { useSyncExternalStore } from "react";
import { hasSavedCheckoutAttempt } from "@/lib/checkout-attempt";

function subscribeToNothing(): () => void {
  return () => {};
}

/**
 * Whether this tab saved a paid Checkout attempt for the Event. The server
 * cannot read sessionStorage, so it renders false; the client snapshot is
 * remembered so the form consuming the key does not flip the page back to full.
 */
export function useHasCheckoutAttempt(event: string): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => hasSavedCheckoutAttempt(event),
    () => false,
  );
}
