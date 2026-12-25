import { describe, expect, it } from "vite-plus/test";

import {
  checkoutAttemptKey,
  transitionCheckoutAttempts,
} from "@/features/registration/checkout-attempt-machine";
import type {
  CheckoutAttempt,
  CheckoutAttemptEffect,
  CheckoutAttempts,
} from "@/features/registration/checkout-attempt-machine";

const KEY = "00000000-0000-4000-8000-000000000000";
const OTHER_KEY = "11111111-1111-4111-8111-111111111111";

const NO_ATTEMPTS: CheckoutAttempts = new Map();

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
        ["event-c", { kind: "restored-after-back-forward", key: OTHER_KEY }],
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

  it("takes every keyed attempt back out of storage on a back-forward restore", () => {
    const transition = transitionCheckoutAttempts(
      withEntries([
        ["event-a", { kind: "saved", key: KEY }],
        ["event-b", { kind: "none" }],
      ]),
      { type: "page-restored" },
    );

    const storage = applyEffects(new Map([["event-a", KEY]]), transition.effects);

    expect(storage.size).toBe(0);
    expect(transition.state.get("event-a")).toEqual({
      kind: "restored-after-back-forward",
      key: KEY,
    });
    expect(transition.state.get("event-b")).toEqual({ kind: "none" });
  });

  it("keeps the key through a hide and back-forward restore, then stores it again on the next hide", () => {
    const remembered = transitionCheckoutAttempts(NO_ATTEMPTS, {
      type: "attempt-saved",
      event: "event-a",
      key: KEY,
    });

    const hidden = transitionCheckoutAttempts(remembered.state, { type: "page-hidden" });
    const restored = transitionCheckoutAttempts(hidden.state, { type: "page-restored" });

    expect(checkoutAttemptKey(restored.state, "event-a")).toBe(KEY);
    expect(applyEffects(new Map(), restored.effects).size).toBe(0);

    const hiddenAgain = transitionCheckoutAttempts(restored.state, { type: "page-hidden" });

    expect(applyEffects(new Map(), hiddenAgain.effects)).toEqual(new Map([["event-a", KEY]]));
  });
});
