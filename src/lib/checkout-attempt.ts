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

const pageAttempts = new Map<string, string | null>();

const attemptListeners = new Set<() => void>();

function notifyCheckoutAttempt(): void {
  for (const listener of attemptListeners) listener();
}

export function subscribeCheckoutAttempt(listener: () => void): () => void {
  attemptListeners.add(listener);

  return () => {
    attemptListeners.delete(listener);
  };
}

export function currentCheckoutAttempt(event: string): string | null {
  if (pageAttempts.has(event)) return pageAttempts.get(event) ?? null;

  let stored: string | null = null;

  try {
    const storage = tabStorage();
    const value = storage?.getItem(storageKey(event)) ?? null;

    storage?.removeItem(storageKey(event));
    stored = value && isCheckoutAttemptKey(value) ? value : null;
  } catch {
    stored = null;
  }

  pageAttempts.set(event, stored);

  return stored;
}

export function saveCheckoutAttempt(event: string, key: string): void {
  pageAttempts.set(event, key);

  try {
    tabStorage()?.setItem(storageKey(event), key);
  } catch {}

  notifyCheckoutAttempt();
}

export function clearCheckoutAttempt(event: string): void {
  pageAttempts.set(event, null);

  try {
    tabStorage()?.removeItem(storageKey(event));
  } catch {}

  notifyCheckoutAttempt();
}
