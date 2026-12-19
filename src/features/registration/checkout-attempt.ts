import {
  checkoutAttemptKey,
  hasCheckoutAttempt,
  transitionCheckoutAttempts,
} from "@/features/registration/checkout-attempt-machine";
import type {
  CheckoutAttemptEffect,
  CheckoutAttemptEvent,
  CheckoutAttempts,
} from "@/features/registration/checkout-attempt-machine";
import { casesHandled } from "@/shared/defects";

function storageKey(event: string): string {
  return `huia:checkout-attempt:${event}`;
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

/** Subscribe to in-memory checkout attempt changes from saving or clearing a key, returning an unsubscribe function. */
export function subscribeCheckoutAttempt(listener: () => void): () => void {
  attemptListeners.add(listener);

  return () => {
    attemptListeners.delete(listener);
  };
}

function applyEffect(effect: CheckoutAttemptEffect): void {
  switch (effect.type) {
    case "store":
      return writeTabStorage((storage) => storage.setItem(storageKey(effect.event), effect.key));
    case "drop":
      return writeTabStorage((storage) => storage.removeItem(storageKey(effect.event)));
    default:
      return casesHandled(effect);
  }
}

function writeTabStorage(write: (storage: Storage) => void): void {
  try {
    const storage = tabStorage();

    if (storage) write(storage);
    // oxlint-disable-next-line eslint/no-empty -- sessionStorage writes can throw when blocked or full, and the in-memory attempt state stays authoritative
  } catch {}
}

function send(event: CheckoutAttemptEvent): CheckoutAttempts {
  const transition = transitionCheckoutAttempts(attempts, event);

  attempts = transition.state;

  for (const effect of transition.effects ?? []) applyEffect(effect);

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
  send({ type: "page-hidden" });
}

function handlePageShow(pageTransition: PageTransitionEvent): void {
  if (!pageTransition.persisted) return;

  send({ type: "page-restored" });
}

let pageLifecycleBound = false;

function bindPageLifecycle(): void {
  if (pageLifecycleBound) return;
  pageLifecycleBound = true;
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("pageshow", handlePageShow);
}

/** Return the Event's remembered submission key, consuming any stored copy on first read and treating malformed stored values as absent. */
export function currentCheckoutAttempt(event: string): string | null {
  if (hasCheckoutAttempt(attempts, event)) return checkoutAttemptKey(attempts, event);

  bindPageLifecycle();

  return checkoutAttemptKey(
    send({ type: "stored-attempt-read", event, stored: readStoredAttempt(event) }),
    event,
  );
}

/** Save the Event's submission key in memory and session storage and notify subscribers. */
export function saveCheckoutAttempt(event: string, key: string): void {
  bindPageLifecycle();
  send({ type: "attempt-saved", event, key });
  notifyCheckoutAttempt();
}

/** Forget the Event's submission key, remove its stored copy and notify subscribers. */
export function clearCheckoutAttempt(event: string): void {
  send({ type: "attempt-cleared", event });
  notifyCheckoutAttempt();
}
