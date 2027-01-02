import { describe, expect, it } from "vite-plus/test";

import { transitionCheckoutAttempts } from "@/features/registration/checkout-attempt-machine";
import type {
  CheckoutAttempt,
  CheckoutAttemptEffect,
  CheckoutAttempts,
} from "@/features/registration/checkout-attempt-machine";

const KEY = "00000000-0000-4000-8000-000000000000";
const OTHER_KEY = "11111111-1111-4111-8111-111111111111";

function withEntries(entries: readonly (readonly [string, CheckoutAttempt])[]): CheckoutAttempts {
  return new Map(entries);
}

function applyEffects(
  storage: Map<string, string>,
  effects: readonly CheckoutAttemptEffect[] = [],
): Map<string, string> {
  for (const effect of effects) {
    if (effect.type === "store") storage.set(effect.event, effect.key);
    else storage.delete(effect.event);
  }

  return storage;
}

describe("checkout attempt machine", () => {
  it("stores every keyed attempt when the page hides, and leaves a cleared one alone", () => {
    const transition = transitionCheckoutAttempts(
      withEntries([
        ["event-a", { kind: "consumed", key: KEY }],
        ["event-b", { kind: "none" }],
        ["event-c", { kind: "saved", key: OTHER_KEY }],
      ]),
      { type: "page-hidden" },
    );

    const storage = applyEffects(new Map(), transition.effects);

    expect(storage).toEqual(
      new Map([
        ["event-a", KEY],
        ["event-c", OTHER_KEY],
      ]),
    );
    expect(transition.state.get("event-a")).toEqual({ kind: "saved", key: KEY });
    expect(transition.state.get("event-c")).toEqual({ kind: "saved", key: OTHER_KEY });
    expect(transition.state.get("event-b")).toEqual({ kind: "none" });
  });
});
