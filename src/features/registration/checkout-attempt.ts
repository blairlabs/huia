import {
  checkoutAttemptKey,
  hasCheckoutAttempt,
  reduceCheckoutAttempts,
  type CheckoutAttemptEffect,
  type CheckoutAttemptEvent,
  type CheckoutAttempts,
} from "@/features/registration/checkout-attempt-machine";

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

let attempts: CheckoutAttempts = new Map();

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

function applyEffect(effect: CheckoutAttemptEffect): void {
  try {
    const storage = tabStorage();

    if (effect.type === "store") storage?.setItem(storageKey(effect.event), effect.key);
    else storage?.removeItem(storageKey(effect.event));
  } catch {}
}

function send(event: CheckoutAttemptEvent): CheckoutAttempts {
  const transition = reduceCheckoutAttempts(attempts, event);

  attempts = transition.attempts;

  for (const effect of transition.effects) applyEffect(effect);

  return attempts;
}

function readStoredAttempt(event: string): string | null {
  try {
    return tabStorage()?.getItem(storageKey(event)) ?? null;
  } catch {
    return null;
  }
}

function handlePageHide(): void {
  send({ type: "page-hide" });
}

function handlePageShow(pageTransition: PageTransitionEvent): void {
  if (!pageTransition.persisted) return;

  send({ type: "page-show-restored" });
}

let pageLifecycleBound = false;

function bindPageLifecycle(): void {
  if (pageLifecycleBound) return;
  pageLifecycleBound = true;
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("pageshow", handlePageShow);
}

export function currentCheckoutAttempt(event: string): string | null {
  if (hasCheckoutAttempt(attempts, event)) return checkoutAttemptKey(attempts, event);

  bindPageLifecycle();

  return checkoutAttemptKey(
    send({ type: "consume", event, stored: readStoredAttempt(event) }),
    event,
  );
}

export function saveCheckoutAttempt(event: string, key: string): void {
  bindPageLifecycle();
  send({ type: "remember", event, key });
  notifyCheckoutAttempt();
}

export function clearCheckoutAttempt(event: string): void {
  send({ type: "clear", event });
  notifyCheckoutAttempt();
}
