import { describe, expect, it } from "vitest";

import {
  checkoutAttemptKey,
  hasCheckoutAttempt,
  reduceCheckoutAttempts,
  type CheckoutAttempt,
  type CheckoutAttemptEffect,
  type CheckoutAttempts,
} from "./checkout-attempt-machine";

const KEY = "00000000-0000-4000-8000-000000000000";
const OTHER_KEY = "11111111-1111-4111-8111-111111111111";

const NO_ATTEMPTS: CheckoutAttempts = new Map();

function withEntries(entries: readonly (readonly [string, CheckoutAttempt])[]): CheckoutAttempts {
  return new Map(entries);
}

function applyEffects(
  storage: Map<string, string>,
  effects: readonly CheckoutAttemptEffect[],
): Map<string, string> {
  for (const effect of effects) {
    if (effect.type === "store") storage.set(effect.event, effect.key);
    else storage.delete(effect.event);
  }

  return storage;
}

describe("checkout attempt machine", () => {
  it("knows nothing about an event before its first read", () => {
    expect(hasCheckoutAttempt(NO_ATTEMPTS, "event-a")).toBe(false);
    expect(checkoutAttemptKey(NO_ATTEMPTS, "event-a")).toBeNull();
  });

  it("saves a submission key and stores it for the next page load", () => {
    const transition = reduceCheckoutAttempts(NO_ATTEMPTS, {
      type: "remember",
      event: "event-a",
      key: KEY,
    });

    expect(transition.attempts.get("event-a")).toEqual({ status: "saved", key: KEY });
    expect(transition.effects).toEqual([{ type: "store", event: "event-a", key: KEY }]);
    expect(checkoutAttemptKey(transition.attempts, "event-a")).toBe(KEY);
  });

  it("consumes a stored key and drops the stored copy", () => {
    const transition = reduceCheckoutAttempts(NO_ATTEMPTS, {
      type: "consume",
      event: "event-a",
      stored: KEY,
    });

    expect(transition.attempts.get("event-a")).toEqual({ status: "consumed", key: KEY });
    expect(transition.effects).toEqual([{ type: "drop", event: "event-a" }]);
  });

  it("consumes an empty or malformed stored value as no attempt", () => {
    for (const stored of [null, "not-a-submission-key"]) {
      const transition = reduceCheckoutAttempts(NO_ATTEMPTS, {
        type: "consume",
        event: "event-a",
        stored,
      });

      expect(transition.attempts.get("event-a")).toEqual({ status: "none" });
      expect(transition.effects).toEqual([{ type: "drop", event: "event-a" }]);
    }
  });

  it("clears the attempt and drops the stored copy", () => {
    const transition = reduceCheckoutAttempts(
      withEntries([["event-a", { status: "saved", key: KEY }]]),
      { type: "clear", event: "event-a" },
    );

    expect(transition.attempts.get("event-a")).toEqual({ status: "none" });
    expect(checkoutAttemptKey(transition.attempts, "event-a")).toBeNull();
    expect(transition.effects).toEqual([{ type: "drop", event: "event-a" }]);
  });

  it("stores every keyed attempt when the page hides, and leaves a cleared one alone", () => {
    const transition = reduceCheckoutAttempts(
      withEntries([
        ["event-a", { status: "consumed", key: KEY }],
        ["event-b", { status: "none" }],
        ["event-c", { status: "restored-after-back-forward", key: OTHER_KEY }],
      ]),
      { type: "page-hide" },
    );

    const storage = applyEffects(new Map(), transition.effects);

    expect(storage).toEqual(
      new Map([
        ["event-a", KEY],
        ["event-c", OTHER_KEY],
      ]),
    );
    expect(transition.attempts.get("event-a")).toEqual({ status: "saved", key: KEY });
    expect(transition.attempts.get("event-c")).toEqual({ status: "saved", key: OTHER_KEY });
    expect(transition.attempts.get("event-b")).toEqual({ status: "none" });
  });

  it("takes every keyed attempt back out of storage on a back-forward restore", () => {
    const transition = reduceCheckoutAttempts(
      withEntries([
        ["event-a", { status: "saved", key: KEY }],
        ["event-b", { status: "none" }],
      ]),
      { type: "page-show-restored" },
    );

    const storage = applyEffects(new Map([["event-a", KEY]]), transition.effects);

    expect(storage.size).toBe(0);
    expect(transition.attempts.get("event-a")).toEqual({
      status: "restored-after-back-forward",
      key: KEY,
    });
    expect(transition.attempts.get("event-b")).toEqual({ status: "none" });
  });

  it("keeps the key through a hide and back-forward restore, then stores it again on the next hide", () => {
    const remembered = reduceCheckoutAttempts(NO_ATTEMPTS, {
      type: "remember",
      event: "event-a",
      key: KEY,
    });

    const hidden = reduceCheckoutAttempts(remembered.attempts, { type: "page-hide" });
    const restored = reduceCheckoutAttempts(hidden.attempts, { type: "page-show-restored" });

    expect(checkoutAttemptKey(restored.attempts, "event-a")).toBe(KEY);
    expect(applyEffects(new Map(), restored.effects).size).toBe(0);

    const hiddenAgain = reduceCheckoutAttempts(restored.attempts, { type: "page-hide" });

    expect(applyEffects(new Map(), hiddenAgain.effects)).toEqual(new Map([["event-a", KEY]]));
  });
});
