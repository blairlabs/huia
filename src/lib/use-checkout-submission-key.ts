import { useSyncExternalStore } from "react";
import { readCheckoutAttempt } from "@/lib/checkout-attempt";

function subscribeToNothing(): () => void {
  return () => {};
}

export function useCheckoutSubmissionKey(event: string): string | undefined {
  return useSyncExternalStore(
    subscribeToNothing,
    () => readCheckoutAttempt(event) ?? undefined,
    () => undefined,
  );
}
