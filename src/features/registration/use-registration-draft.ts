import { useMemo, useSyncExternalStore } from "react";
import {
  parseRegistrationDraft,
  storedRegistrationDraft,
  subscribeCheckoutAttempt,
} from "@/features/registration/checkout-attempt";
import type { RegistrationDraft } from "@/features/registration/checkout-attempt";

/** Return the Registration details this tab kept for the Event, or null when there are none or during server rendering. */
export function useRegistrationDraft(event: string): RegistrationDraft | null {
  const stored = useSyncExternalStore(
    subscribeCheckoutAttempt,
    () => storedRegistrationDraft(event),
    () => null,
  );

  return useMemo(() => parseRegistrationDraft(stored), [stored]);
}
