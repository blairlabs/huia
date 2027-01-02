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
import type { PublicEvent } from "@/features/public-event/use-public-event";
import { casesHandled } from "@/shared/defects";
import { parseJson } from "@/shared/json";
import { participantAnswersSchema } from "@/shared/participant-answers";
import { Result } from "effect";
import { z } from "zod";

function storageKey(event: string): string {
  return `huia:checkout-attempt:${event}`;
}

function draftStorageKey(event: string): string {
  return `huia:registration-draft:${event}`;
}

const registrationDraftSchema = z.object({
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  answers: participantAnswersSchema,
  discountCode: z.string(),
  questions: z.record(z.string(), z.string()),
});

/** Registration form details kept in this tab while its visitor is on Stripe's payment page, with a snapshot of each question they answered. */
export type RegistrationDraft = z.infer<typeof registrationDraftSchema>;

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

function readTabStorage(key: string): string | null {
  try {
    return tabStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Events whose attempt session storage held when the page hid, so a copy missing later was cleared by another page. */
let storedOnHide: string[] = [];

function handlePageHide(): void {
  send({ type: "page-hidden" });
  storedOnHide = [...attempts.keys()].filter(
    (event) => readTabStorage(storageKey(event)) === checkoutAttemptKey(attempts, event),
  );
}

function handlePageShow(pageTransition: PageTransitionEvent): void {
  if (!pageTransition.persisted) return;

  for (const event of storedOnHide) {
    send({ type: "stored-attempt-read", event, stored: readTabStorage(storageKey(event)) });
  }

  notifyCheckoutAttempt();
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
    send({ type: "stored-attempt-read", event, stored: readTabStorage(storageKey(event)) }),
    event,
  );
}

/** Save the Event's submission key in memory and session storage and notify subscribers. */
export function saveCheckoutAttempt(event: string, key: string): void {
  bindPageLifecycle();
  send({ type: "attempt-saved", event, key });
  notifyCheckoutAttempt();
}

/** Keep the Event's Registration details in session storage until the attempt is cleared or the tab closes. */
export function saveRegistrationDraft(event: string, draft: RegistrationDraft): void {
  writeTabStorage((storage) => storage.setItem(draftStorageKey(event), JSON.stringify(draft)));
  notifyCheckoutAttempt();
}

/** Return the Event's stored Registration details as JSON, a stable snapshot for React, or null when there are none. */
export function storedRegistrationDraft(event: string): string | null {
  return readTabStorage(draftStorageKey(event));
}

/** Parse stored Registration details, treating malformed ones as absent. */
export function parseRegistrationDraft(stored: string | null): RegistrationDraft | null {
  if (stored === null) return null;

  return registrationDraftSchema.safeParse(Result.getOrNull(parseJson(stored))).data ?? null;
}

/** Snapshot each question as the visitor saw it, keyed by field ID. */
export function questionSnapshots(fields: PublicEvent["fields"]): Record<string, string> {
  return Object.fromEntries(fields.map((field) => [field._id, JSON.stringify(field)]));
}

/** Return the draft's answers to questions that have not changed since they were answered, so nobody appears to agree to new wording. */
export function restoredAnswers(
  draft: RegistrationDraft | null,
  fields: PublicEvent["fields"],
): RegistrationDraft["answers"] {
  const current = questionSnapshots(fields);

  return Object.fromEntries(
    Object.entries(draft?.answers ?? {}).filter(
      ([id]) => current[id] !== undefined && current[id] === draft?.questions[id],
    ),
  );
}

/** Forget the Event's submission key and Registration details, remove their stored copies and notify subscribers. */
export function clearCheckoutAttempt(event: string): void {
  writeTabStorage((storage) => storage.removeItem(draftStorageKey(event)));
  send({ type: "attempt-cleared", event });
  notifyCheckoutAttempt();
}
