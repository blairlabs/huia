import { isCheckoutAttemptKey } from "@/shared/checkout-attempt";
import type { AppliedTransition } from "@/shared/state-machine";

export type CheckoutAttempt =
  | { kind: "none" }
  | { kind: "saved"; key: string }
  | { kind: "consumed"; key: string }
  | { kind: "restored-after-back-forward"; key: string };

export type CheckoutAttempts = ReadonlyMap<string, CheckoutAttempt>;

export type CheckoutAttemptEvent =
  | { type: "attempt-saved"; event: string; key: string }
  | { type: "stored-attempt-read"; event: string; stored: string | null }
  | { type: "attempt-cleared"; event: string }
  | { type: "page-hide" }
  | { type: "page-show-restored" };

export type CheckoutAttemptEffect =
  | { type: "store"; event: string; key: string }
  | { type: "drop"; event: string };

export type CheckoutAttemptTransition = AppliedTransition<
  CheckoutAttempts,
  never,
  CheckoutAttemptEffect
>;

export function hasCheckoutAttempt(attempts: CheckoutAttempts, event: string): boolean {
  return attempts.has(event);
}

export function checkoutAttemptKey(attempts: CheckoutAttempts, event: string): string | null {
  const attempt = attempts.get(event);

  return attempt === undefined || attempt.kind === "none" ? null : attempt.key;
}

export function transitionCheckoutAttempts(
  attempts: CheckoutAttempts,
  event: CheckoutAttemptEvent,
): CheckoutAttemptTransition {
  switch (event.type) {
    case "attempt-saved":
      return {
        outcome: "applied",
        state: withAttempt(attempts, event.event, { kind: "saved", key: event.key }),
        effects: [{ type: "store", event: event.event, key: event.key }],
      };
    case "stored-attempt-read": {
      const key = event.stored !== null && isCheckoutAttemptKey(event.stored) ? event.stored : null;

      return {
        outcome: "applied",
        state: withAttempt(
          attempts,
          event.event,
          key === null ? { kind: "none" } : { kind: "consumed", key },
        ),
        effects: [{ type: "drop", event: event.event }],
      };
    }

    case "attempt-cleared":
      return {
        outcome: "applied",
        state: withAttempt(attempts, event.event, { kind: "none" }),
        effects: [{ type: "drop", event: event.event }],
      };
    case "page-hide":
      return saveKeyedAttempts(attempts);
    case "page-show-restored":
      return takeKeyedAttempts(attempts);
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

  return { outcome: "applied", state: next, effects };
}

function takeKeyedAttempts(attempts: CheckoutAttempts): CheckoutAttemptTransition {
  const next = new Map(attempts);
  const effects: CheckoutAttemptEffect[] = [];

  for (const [event, attempt] of attempts) {
    if (attempt.kind === "none") continue;

    next.set(event, { kind: "restored-after-back-forward", key: attempt.key });
    effects.push({ type: "drop", event });
  }

  return { outcome: "applied", state: next, effects };
}
