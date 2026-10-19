import { isCheckoutAttemptKey } from "@/convex/lib/checkoutAttempt";

// Hands a paid registration attempt's key across the trip to Stripe. The form
// stores it only immediately before redirecting, and takes it (read + remove)
// when it mounts again, so Stripe's cancel URL (a same-tab reload of /register)
// and browser Back resume the same pending checkout. Because the key is removed
// on read, a tab duplicated or opened from a register page never inherits it.
// If sessionStorage is unavailable (e.g. some private modes), callers fall back
// to the in-memory key they already hold.

function storageKey(org: string, event: string): string {
  return `lectern:checkout-attempt:${org}/${event}`;
}

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function takeCheckoutAttempt(org: string, event: string): string | null {
  try {
    const storage = tabStorage();
    const stored = storage?.getItem(storageKey(org, event)) ?? null;
    storage?.removeItem(storageKey(org, event));
    return stored && isCheckoutAttemptKey(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function saveCheckoutAttempt(org: string, event: string, key: string): void {
  try {
    tabStorage()?.setItem(storageKey(org, event), key);
  } catch {
    // Storage full or blocked: the in-memory key still covers this page.
  }
}

// Called once the attempt has produced a registration (a key stored before the
// redirect may still be there after a successful payment or a back-forward
// cache restore), so the next registration in this tab starts a new attempt.
export function clearCheckoutAttempt(org: string, event: string): void {
  try {
    tabStorage()?.removeItem(storageKey(org, event));
  } catch {
    // Nothing to clear.
  }
}
