import { afterEach, describe, expect, it, vi } from "vitest";

const ATTEMPT_KEY = "00000000-0000-4000-8000-000000000000";
const STORAGE_KEY = "lectern:checkout-attempt:event-a";

function stubSessionStorage(initial: Record<string, string> = {}): Map<string, string> {
  const items = new Map<string, string>(Object.entries(initial));

  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });

  return items;
}

async function loadCheckoutAttempt() {
  vi.resetModules();

  return await import("./checkout-attempt");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("checkout attempt storage", () => {
  it("consumes the stored key on the first read and remembers it", async () => {
    const items = stubSessionStorage({ [STORAGE_KEY]: ATTEMPT_KEY });
    const { currentCheckoutAttempt } = await loadCheckoutAttempt();

    expect(currentCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
    expect(items.size).toBe(0);
    expect(currentCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
  });

  it("has no attempt on a fresh page with empty storage", async () => {
    stubSessionStorage();

    const { currentCheckoutAttempt } = await loadCheckoutAttempt();

    expect(currentCheckoutAttempt("event-a")).toBeNull();
  });

  it("survives a page load and is consumed by the next one", async () => {
    const items = stubSessionStorage();
    const firstPage = await loadCheckoutAttempt();

    firstPage.saveCheckoutAttempt("event-a", ATTEMPT_KEY);
    expect(items.get(STORAGE_KEY)).toBe(ATTEMPT_KEY);

    const nextPage = await loadCheckoutAttempt();

    expect(nextPage.currentCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
    expect(items.size).toBe(0);
  });

  it("ignores stored values that are not submission keys", async () => {
    const items = stubSessionStorage({ [STORAGE_KEY]: "not-a-submission-key" });
    const { currentCheckoutAttempt } = await loadCheckoutAttempt();

    expect(currentCheckoutAttempt("event-a")).toBeNull();
    expect(items.size).toBe(0);
  });

  it("clears the remembered and stored attempt", async () => {
    stubSessionStorage();

    const { clearCheckoutAttempt, currentCheckoutAttempt, saveCheckoutAttempt } =
      await loadCheckoutAttempt();

    saveCheckoutAttempt("event-a", ATTEMPT_KEY);
    clearCheckoutAttempt("event-a");

    expect(currentCheckoutAttempt("event-a")).toBeNull();

    const nextPage = await loadCheckoutAttempt();

    expect(nextPage.currentCheckoutAttempt("event-a")).toBeNull();
  });

  it("notifies subscribers when an attempt is saved and cleared", async () => {
    stubSessionStorage();

    const { clearCheckoutAttempt, saveCheckoutAttempt, subscribeCheckoutAttempt } =
      await loadCheckoutAttempt();

    const listener = vi.fn<() => void>();
    const unsubscribe = subscribeCheckoutAttempt(listener);

    saveCheckoutAttempt("event-a", ATTEMPT_KEY);
    expect(listener).toHaveBeenCalledTimes(1);

    clearCheckoutAttempt("event-a");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    saveCheckoutAttempt("event-a", ATTEMPT_KEY);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
