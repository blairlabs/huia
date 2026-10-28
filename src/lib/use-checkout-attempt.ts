import { useCallback, useSyncExternalStore } from "react";
import { hasSavedCheckoutAttempt, subscribeCheckoutAttempt } from "@/lib/checkout-attempt";

/**
 * Whether this tab saved a paid Checkout attempt for the Event. The server
 * cannot read sessionStorage, so it renders false; the client snapshot is
 * remembered so the form consuming the key does not flip the page back to full.
 * Subscribing keeps the page reactive when the form saves or clears an attempt.
 */
export function useHasCheckoutAttempt(event: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => subscribeCheckoutAttempt(event, listener),
    [event],
  );

  return useSyncExternalStore(
    subscribe,
    () => hasSavedCheckoutAttempt(event),
    () => false,
  );
}
