import { isCheckoutAttemptKey } from "@/convex/lib/checkoutAttempt";

// The current paid registration attempt for an event, kept in this tab's
// sessionStorage so Stripe's cancel URL (a same-tab reload of /register) and
// browser Back resume the same pending checkout. The key never leaves the tab.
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

export function loadCheckoutAttempt(org: string, event: string): string | null {
  try {
    const stored = tabStorage()?.getItem(storageKey(org, event)) ?? null;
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

// Called once the attempt has produced a registration, so the next
// registration in this tab (e.g. a second child) starts a new attempt.
export function clearCheckoutAttempt(org: string, event: string): void {
  try {
    tabStorage()?.removeItem(storageKey(org, event));
  } catch {
    // Nothing to clear.
  }
}
