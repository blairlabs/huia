import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { asId } from "@/shared/ids";

const ATTEMPT_KEY = "00000000-0000-4000-8000-000000000000";
const STORAGE_KEY = "huia:checkout-attempt:event-a";

type PageTransitionListener = (transition: { persisted: boolean }) => void;

const pageListeners = new Map<string, PageTransitionListener[]>();

function dispatchPageTransition(type: "pagehide" | "pageshow", persisted = false): void {
  for (const listener of pageListeners.get(type) ?? []) listener({ persisted });
}

function stubSessionStorage(initial: Record<string, string> = {}): Map<string, string> {
  const items = new Map<string, string>(Object.entries(initial));

  pageListeners.clear();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
    addEventListener: (type: string, listener: PageTransitionListener) => {
      pageListeners.set(type, [...(pageListeners.get(type) ?? []), listener]);
    },
  });

  return items;
}

async function loadCheckoutAttempt() {
  vi.resetModules();

  return await import("@/features/registration/checkout-attempt");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("checkout attempt storage", () => {
  it("writes the key back when the page unloads, so a reload resumes it", async () => {
    const items = stubSessionStorage({ [STORAGE_KEY]: ATTEMPT_KEY });
    const firstPage = await loadCheckoutAttempt();

    expect(firstPage.currentCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
    expect(items.size).toBe(0);

    dispatchPageTransition("pagehide");
    expect(items.get(STORAGE_KEY)).toBe(ATTEMPT_KEY);

    const reloaded = await loadCheckoutAttempt();

    expect(reloaded.currentCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
  });

  it("takes the key out of storage again when the page returns from the back-forward cache", async () => {
    const items = stubSessionStorage({ [STORAGE_KEY]: ATTEMPT_KEY });
    const { currentCheckoutAttempt } = await loadCheckoutAttempt();

    currentCheckoutAttempt("event-a");
    dispatchPageTransition("pagehide");
    dispatchPageTransition("pageshow", true);

    expect(items.size).toBe(0);
    expect(currentCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
  });

  it.each(["full", "blocked"])(
    "keeps the key in memory on a back-forward restore when session storage is %s",
    async (problem) => {
      stubSessionStorage();

      const refuse = () => {
        throw new Error(`Session storage is ${problem}`);
      };

      vi.spyOn(window.sessionStorage, "setItem").mockImplementation(refuse);

      if (problem === "blocked") {
        vi.spyOn(window.sessionStorage, "getItem").mockImplementation(refuse);
      }

      const { currentCheckoutAttempt, saveCheckoutAttempt } = await loadCheckoutAttempt();

      saveCheckoutAttempt("event-a", ATTEMPT_KEY);
      dispatchPageTransition("pagehide");
      dispatchPageTransition("pageshow", true);

      expect(currentCheckoutAttempt("event-a")).toBe(ATTEMPT_KEY);
    },
  );

  it("forgets the key on a back-forward restore when a later page in the tab cleared it", async () => {
    const items = stubSessionStorage({ [STORAGE_KEY]: ATTEMPT_KEY });
    const form = await loadCheckoutAttempt();
    const changed = vi.fn<() => void>();

    form.currentCheckoutAttempt("event-a");
    form.subscribeCheckoutAttempt(changed);
    dispatchPageTransition("pagehide");

    (await loadCheckoutAttempt()).clearCheckoutAttempt("event-a");
    expect(items.size).toBe(0);

    dispatchPageTransition("pageshow", true);
    expect(form.currentCheckoutAttempt("event-a")).toBeNull();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("does not write back an attempt that was cleared", async () => {
    const items = stubSessionStorage({ [STORAGE_KEY]: ATTEMPT_KEY });
    const { clearCheckoutAttempt, currentCheckoutAttempt } = await loadCheckoutAttempt();

    currentCheckoutAttempt("event-a");
    clearCheckoutAttempt("event-a");
    dispatchPageTransition("pagehide");

    expect(items.size).toBe(0);
  });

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

  it("keeps the entered details for the page Stripe returns to, until the attempt is cleared", async () => {
    const items = stubSessionStorage();

    const draft = {
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: { diet: { optionId: "vegan", label: "Vegan" }, updates: true, note: null },
      discountCode: "EARLYBIRD",
      questions: { diet: "asked" },
    };

    (await loadCheckoutAttempt()).saveRegistrationDraft("event-a", draft);

    const { clearCheckoutAttempt, parseRegistrationDraft, storedRegistrationDraft } =
      await loadCheckoutAttempt();

    expect(parseRegistrationDraft(storedRegistrationDraft("event-a"))).toEqual(draft);
    expect(storedRegistrationDraft("event-b")).toBeNull();

    clearCheckoutAttempt("event-a");
    expect(items.size).toBe(0);
  });

  it("restores only answers whose question has not changed since they were given", async () => {
    const { questionSnapshots, restoredAnswers } = await loadCheckoutAttempt();

    const terms = {
      _id: asId<"participantFields">("terms"),
      label: "I agree to be photographed",
      type: "checkbox" as const,
      required: true,
      options: [],
    };

    const diet = {
      ...terms,
      _id: asId<"participantFields">("diet"),
      label: "Diet",
      type: "text" as const,
    };

    const draft = {
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      answers: { terms: true, diet: "Vegan" },
      discountCode: "",
      questions: questionSnapshots([terms, diet]),
    };

    expect(restoredAnswers(draft, [diet, terms])).toEqual({ terms: true, diet: "Vegan" });
    expect(restoredAnswers(draft, [{ ...terms, label: "I accept the new terms" }, diet])).toEqual({
      diet: "Vegan",
    });
    expect(restoredAnswers(draft, [{ ...terms, required: false }])).toEqual({});
    expect(restoredAnswers(null, [terms])).toEqual({});
  });

  it.each([null, "not json", '{"attendeeName":"Ana Ngata"}'])(
    "treats stored details of %s as absent",
    async (stored) => {
      stubSessionStorage();
      const { parseRegistrationDraft } = await loadCheckoutAttempt();

      expect(parseRegistrationDraft(stored)).toBeNull();
    },
  );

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
