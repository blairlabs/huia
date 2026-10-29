import { useCallback, useSyncExternalStore } from "react";
import {
  currentCheckoutAttempt,
  subscribeCheckoutAttempt,
} from "@/features/registration/checkout-attempt";

export function useCheckoutSubmissionKey(event: string): string | undefined {
  const subscribe = useCallback((listener: () => void) => subscribeCheckoutAttempt(listener), []);

  return useSyncExternalStore(
    subscribe,
    () => currentCheckoutAttempt(event) ?? undefined,
    () => undefined,
  );
}
