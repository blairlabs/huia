import { useCallback, useSyncExternalStore } from "react";
import {
  currentCheckoutAttempt,
  subscribeCheckoutAttempt,
} from "@/features/registration/checkout-attempt";

/** Return the Event's remembered checkout submission key for React rendering, or undefined when none is saved or during server rendering. */
export function useCheckoutSubmissionKey(event: string): string | undefined {
  const subscribe = useCallback((listener: () => void) => subscribeCheckoutAttempt(listener), []);

  return useSyncExternalStore(
    subscribe,
    () => currentCheckoutAttempt(event) ?? undefined,
    () => undefined,
  );
}
