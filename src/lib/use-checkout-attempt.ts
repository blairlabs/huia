import { useCallback, useSyncExternalStore } from "react";
import { hasSavedCheckoutAttempt, subscribeCheckoutAttempt } from "@/lib/checkout-attempt";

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
