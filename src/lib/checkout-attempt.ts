import { isCheckoutAttemptKey } from "@/convex/lib/checkoutAttempt";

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

function hasCheckoutAttempt(event: string): boolean {
  try {
    const stored = tabStorage()?.getItem(storageKey(event)) ?? null;

    return stored !== null && isCheckoutAttemptKey(stored);
  } catch {
    return false;
  }
}

const savedAttempts = new Map<string, boolean>();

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
  } catch {}

  savedAttempts.set(event, true);
  notifyCheckoutAttempt(event);
}

export function clearCheckoutAttempt(event: string): void {
  try {
    tabStorage()?.removeItem(storageKey(event));
  } catch {}

  savedAttempts.set(event, false);
  notifyCheckoutAttempt(event);
}
