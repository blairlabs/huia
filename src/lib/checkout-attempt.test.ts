import { afterEach, describe, expect, it, vi } from "vitest";
import { clearCheckoutAttempt, readCheckoutAttempt, saveCheckoutAttempt } from "./checkout-attempt";

const ATTEMPT_KEY = "00000000-0000-4000-8000-000000000000";
const OTHER_ATTEMPT_KEY = "11111111-1111-4111-8111-111111111111";

function stubSessionStorage(): void {
  const items = new Map<string, string>();

  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("checkout attempt storage", () => {
  it("reads a saved attempt for its own Event without consuming it", () => {
    stubSessionStorage();

    saveCheckoutAttempt("event-a", ATTEMPT_KEY);

    expect(readCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
    expect(readCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
    expect(readCheckoutAttempt("event-b")).toBeNull();
  });

  it("keeps attempts separate per Event", () => {
    stubSessionStorage();

    saveCheckoutAttempt("event-a", ATTEMPT_KEY);
    saveCheckoutAttempt("event-b", OTHER_ATTEMPT_KEY);

    expect(readCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
    expect(readCheckoutAttempt("event-b")).toBe(OTHER_ATTEMPT_KEY);
  });

  it("ignores stored values that are not submission keys", () => {
    stubSessionStorage();

    saveCheckoutAttempt("event-a", "not-a-submission-key");

    expect(readCheckoutAttempt("event-a")).toBeNull();
  });

  it("clears a saved attempt", () => {
    stubSessionStorage();

    saveCheckoutAttempt("event-a", ATTEMPT_KEY);
    clearCheckoutAttempt("event-a");

    expect(readCheckoutAttempt("event-a")).toBeNull();
  });
});
