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

export function readCheckoutAttempt(event: string): string | null {
  try {
    const stored = tabStorage()?.getItem(storageKey(event)) ?? null;

    return stored && isCheckoutAttemptKey(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function saveCheckoutAttempt(event: string, key: string): void {
  try {
    tabStorage()?.setItem(storageKey(event), key);
  } catch {}
}

export function clearCheckoutAttempt(event: string): void {
  try {
    tabStorage()?.removeItem(storageKey(event));
  } catch {}
}
