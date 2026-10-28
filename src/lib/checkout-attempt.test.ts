import { describe, expect, it, vi } from "vitest";
import {
  clearCheckoutAttempt,
  hasSavedCheckoutAttempt,
  saveCheckoutAttempt,
  subscribeCheckoutAttempt,
} from "./checkout-attempt";

const ATTEMPT_KEY = "00000000-0000-4000-8000-000000000000";

describe("checkout attempt listeners", () => {
  it("notifies subscribers when an attempt is saved and cleared", () => {
    const event = "listener-save-clear";
    const listener = vi.fn<() => void>();
    const unsubscribe = subscribeCheckoutAttempt(event, listener);

    expect(hasSavedCheckoutAttempt(event)).toBe(false);

    saveCheckoutAttempt(event, ATTEMPT_KEY);
    expect(hasSavedCheckoutAttempt(event)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    clearCheckoutAttempt(event);
    expect(hasSavedCheckoutAttempt(event)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    saveCheckoutAttempt(event, ATTEMPT_KEY);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("notifies only the Event's subscribers", () => {
    const savedEvent = "listener-event-a";
    const otherEvent = "listener-event-b";
    const savedListener = vi.fn<() => void>();
    const otherListener = vi.fn<() => void>();
    const unsubscribeSaved = subscribeCheckoutAttempt(savedEvent, savedListener);
    const unsubscribeOther = subscribeCheckoutAttempt(otherEvent, otherListener);

    saveCheckoutAttempt(savedEvent, ATTEMPT_KEY);

    expect(savedListener).toHaveBeenCalledTimes(1);
    expect(otherListener).not.toHaveBeenCalled();

    unsubscribeSaved();
    unsubscribeOther();
  });
});
