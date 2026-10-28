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

// Whether this tab saved an attempt for the Event, without consuming it.
function hasCheckoutAttempt(event: string): boolean {
  try {
    const stored = tabStorage()?.getItem(storageKey(event)) ?? null;

    return stored !== null && isCheckoutAttemptKey(stored);
  } catch {
    return false;
  }
}

// The first peek after a page load is remembered per Event, so the form taking
// the key does not make the page flip back to its full state on the next render.
const savedAttempts = new Map<string, boolean>();

// Components showing the register page subscribe per Event: saving an attempt
// while a checkout request is in flight must keep the form mounted even if the
// reactive query reports the Event full.
const attemptListeners = new Map<string, Set<() => void>>();

export function subscribeCheckoutAttempt(event: string, listener: () => void): () => void {
  const listeners = attemptListeners.get(event) ?? new Set<() => void>();

  listeners.add(listener);
  attemptListeners.set(event, listeners);

  return () => {
    listeners.delete(listener);

    if (listeners.size === 0) attemptListeners.delete(event);
  };
}

function notifyCheckoutAttempt(event: string): void {
  for (const listener of attemptListeners.get(event) ?? []) listener();
}

export function hasSavedCheckoutAttempt(event: string): boolean {
  const remembered = savedAttempts.get(event);

  if (remembered !== undefined) return remembered;

  const saved = hasCheckoutAttempt(event);

  savedAttempts.set(event, saved);

  return saved;
}

export function saveCheckoutAttempt(event: string, key: string): void {
  try {
    tabStorage()?.setItem(storageKey(event), key);
  } catch {
    // Storage full or blocked: the in-memory key still covers this page.
  }

  savedAttempts.set(event, true);
  notifyCheckoutAttempt(event);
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

  savedAttempts.set(event, false);
  notifyCheckoutAttempt(event);
}
