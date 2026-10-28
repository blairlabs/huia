import { isCheckoutAttemptKey } from "@/convex/lib/checkoutAttempt";

// Hands a paid registration attempt's key across the trip to Stripe: the form
// stores it just before redirecting and takes it (read + remove) on remount, so
// the cancel URL and browser Back resume the same checkout, and a duplicated tab
// never inherits it. Without sessionStorage, callers fall back to memory.

function storageKey(event: string): string {
  return `lectern:checkout-attempt:${event}`;
}

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function takeCheckoutAttempt(event: string): string | null {
  try {
    const storage = tabStorage();
    const stored = storage?.getItem(storageKey(event)) ?? null;
    storage?.removeItem(storageKey(event));

    return stored && isCheckoutAttemptKey(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function saveCheckoutAttempt(event: string, key: string): void {
  try {
    tabStorage()?.setItem(storageKey(event), key);
  } catch {
    // Storage full or blocked: the in-memory key still covers this page.
  }
}

// Called once the attempt has produced a registration (a key stored before the
// redirect may still be there after a successful payment or a back-forward
// cache restore), so the next registration in this tab starts a new attempt.
export function clearCheckoutAttempt(event: string): void {
  try {
    tabStorage()?.removeItem(storageKey(event));
  } catch {
    // Nothing to clear.
  }
}
