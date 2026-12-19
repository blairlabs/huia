import { isCheckoutAttemptKey } from "@/shared/checkout-attempt";
import { appliedWithEffects } from "@/shared/state-machine";
import type { AppliedTransition } from "@/shared/state-machine";
import { casesHandled } from "@/shared/defects";

/** Per-Event checkout submission key state: absent, saved, consumed from session storage, or restored after back-forward navigation. */
export type CheckoutAttempt =
  | { kind: "none" }
  | { kind: "saved"; key: string }
  | { kind: "consumed"; key: string }
  | { kind: "restored-after-back-forward"; key: string };

/** Read-only map from Event slug to its checkout submission key state. */
export type CheckoutAttempts = ReadonlyMap<string, CheckoutAttempt>;

/** Event accepted by the checkout attempt state machine, carrying the Event slug for key updates and storage reads. */
export type CheckoutAttemptEvent =
  | { type: "attempt-saved"; event: string; key: string }
  | { type: "stored-attempt-read"; event: string; stored: string | null }
  | { type: "attempt-cleared"; event: string }
  | { type: "page-hidden" }
  | { type: "page-restored" };

/** Storage side effect for the caller to apply: persist or drop an Event's checkout submission key. */
export type CheckoutAttemptEffect =
  | { type: "store"; event: string; key: string }
  | { type: "drop"; event: string };

/** Applied transition carrying the next attempt map and the ordered storage effects to apply. */
export type CheckoutAttemptTransition = AppliedTransition<
  CheckoutAttempts,
  never,
  CheckoutAttemptEffect
>;

/** Whether the checkout attempt for an Event slug has been loaded into memory, even when it currently has no key. */
export function hasCheckoutAttempt(attempts: CheckoutAttempts, event: string): boolean {
  return attempts.has(event);
}

/** The current submission key for an Event slug, or null when the Event has no key or has not been read. */
export function checkoutAttemptKey(attempts: CheckoutAttempts, event: string): string | null {
  const attempt = attempts.get(event);

  return attempt === undefined || attempt.kind === "none" ? null : attempt.key;
}

/** Apply a checkout attempt event, returning the next map and storage effects; `page-hidden` stores every keyed attempt while `page-restored` drops their stored copies after back-forward restore without clearing them from memory. */
export function transitionCheckoutAttempts(
  attempts: CheckoutAttempts,
  event: CheckoutAttemptEvent,
): CheckoutAttemptTransition {
  switch (event.type) {
    case "attempt-saved":
      return appliedWithEffects(
        withAttempt(attempts, event.event, { kind: "saved", key: event.key }),
        [{ type: "store", event: event.event, key: event.key }],
      );
    case "stored-attempt-read": {
      const key = event.stored !== null && isCheckoutAttemptKey(event.stored) ? event.stored : null;

      return appliedWithEffects(
        withAttempt(
          attempts,
          event.event,
          key === null ? { kind: "none" } : { kind: "consumed", key },
        ),
        [{ type: "drop", event: event.event }],
      );
    }

    case "attempt-cleared":
      return appliedWithEffects(withAttempt(attempts, event.event, { kind: "none" }), [
        { type: "drop", event: event.event },
      ]);
    case "page-hidden":
      return saveKeyedAttempts(attempts);
    case "page-restored":
      return takeKeyedAttempts(attempts);
    default:
      return casesHandled(event);
  }
}

function withAttempt(
  attempts: CheckoutAttempts,
  event: string,
  attempt: CheckoutAttempt,
): CheckoutAttempts {
  const next = new Map(attempts);

  next.set(event, attempt);

  return next;
}

function saveKeyedAttempts(attempts: CheckoutAttempts): CheckoutAttemptTransition {
  const next = new Map(attempts);
  const effects: CheckoutAttemptEffect[] = [];

  for (const [event, attempt] of attempts) {
    if (attempt.kind === "none") continue;

    next.set(event, { kind: "saved", key: attempt.key });
    effects.push({ type: "store", event, key: attempt.key });
  }

  return appliedWithEffects(next, effects);
}

function takeKeyedAttempts(attempts: CheckoutAttempts): CheckoutAttemptTransition {
  const next = new Map(attempts);
  const effects: CheckoutAttemptEffect[] = [];

  for (const [event, attempt] of attempts) {
    if (attempt.kind === "none") continue;

    next.set(event, { kind: "restored-after-back-forward", key: attempt.key });
    effects.push({ type: "drop", event });
  }

  return appliedWithEffects(next, effects);
}
