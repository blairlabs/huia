import { isCheckoutAttemptKey } from "@/shared/checkout-attempt";

export type CheckoutAttempt =
  | { status: "none" }
  | { status: "saved"; key: string }
  | { status: "consumed"; key: string }
  | { status: "restored-after-back-forward"; key: string };

export type CheckoutAttempts = ReadonlyMap<string, CheckoutAttempt>;

export type CheckoutAttemptEvent =
  | { type: "remember"; event: string; key: string }
  | { type: "consume"; event: string; stored: string | null }
  | { type: "clear"; event: string }
  | { type: "page-hide" }
  | { type: "page-show-restored" };

export type CheckoutAttemptEffect =
  | { type: "store"; event: string; key: string }
  | { type: "drop"; event: string };

export type CheckoutAttemptTransition = {
  attempts: CheckoutAttempts;
  effects: readonly CheckoutAttemptEffect[];
};

export function hasCheckoutAttempt(attempts: CheckoutAttempts, event: string): boolean {
  return attempts.has(event);
}

export function checkoutAttemptKey(attempts: CheckoutAttempts, event: string): string | null {
  const attempt = attempts.get(event);

  return attempt === undefined || attempt.status === "none" ? null : attempt.key;
}

export function reduceCheckoutAttempts(
  attempts: CheckoutAttempts,
  event: CheckoutAttemptEvent,
): CheckoutAttemptTransition {
  switch (event.type) {
    case "remember":
      return {
        attempts: withAttempt(attempts, event.event, { status: "saved", key: event.key }),
        effects: [{ type: "store", event: event.event, key: event.key }],
      };
    case "consume": {
      const key = event.stored !== null && isCheckoutAttemptKey(event.stored) ? event.stored : null;

      return {
        attempts: withAttempt(
          attempts,
          event.event,
          key === null ? { status: "none" } : { status: "consumed", key },
        ),
        effects: [{ type: "drop", event: event.event }],
      };
    }

    case "clear":
      return {
        attempts: withAttempt(attempts, event.event, { status: "none" }),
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
    if (attempt.status === "none") continue;

    next.set(event, { status: "saved", key: attempt.key });
    effects.push({ type: "store", event, key: attempt.key });
  }

  return { attempts: next, effects };
}

function takeKeyedAttempts(attempts: CheckoutAttempts): CheckoutAttemptTransition {
  const next = new Map(attempts);
  const effects: CheckoutAttemptEffect[] = [];

  for (const [event, attempt] of attempts) {
    if (attempt.status === "none") continue;

    next.set(event, { status: "restored-after-back-forward", key: attempt.key });
    effects.push({ type: "drop", event });
  }

  return { attempts: next, effects };
}
