import { ConvexError } from "convex/values";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import {
  WRITE_CONFLICT_MESSAGE,
  WRITE_RATE_MESSAGE,
  isWriteConflict,
  retryRefusedMutation,
  retryWriteConflicts,
} from "@/convex/lib/writeConflicts";
import { itemAt } from "@/shared/item-at-test-helper";

const CONFLICT = new Error(
  'Documents read from or written to the "eventRegistrationCounts" table changed while this mutation was being run and on every subsequent retry.',
);

const WRITE_RATE_TEXT =
  "Too many writes per second. Your deployment is limited to 4 MiB bytes written per second. Reduce your write rate or upgrade to a larger deployment.";

/** The refusal as an action in Convex's runtime sees it. */
const WRITE_RATE = new Error(WRITE_RATE_TEXT);

/** The refusal as a Node action sees it. */
const WRITE_RATE_IN_NODE = new Error(
  JSON.stringify({ code: "TooManyWrites", message: WRITE_RATE_TEXT }),
);

function failingTimes(times: number, cause: Error) {
  let calls = 0;

  return {
    calls: () => calls,
    run: async () => {
      calls += 1;

      return calls <= times ? await Promise.reject(cause) : "registered";
    },
  };
}

/** Settle `retryWriteConflicts` under fake timers, returning its outcome and how long it waited. */
async function settle(run: () => Promise<string>) {
  const startedAt = Date.now();
  const outcome = Promise.allSettled([retryWriteConflicts(run)]);
  await vi.runAllTimersAsync();

  return { outcome: itemAt(await outcome, 0), waitedMs: Date.now() - startedAt };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("recognises Convex's write conflict refusal and nothing else", () => {
  expect(isWriteConflict(CONFLICT)).toBe(true);
  expect(
    isWriteConflict(new Error("[Request ID: 1] Server Error OptimisticConcurrencyControlFailure")),
  ).toBe(true);
  expect(isWriteConflict(new ConvexError("This event is full"))).toBe(false);
  expect(isWriteConflict(new Error("fetch failed"))).toBe(false);
});

test("retries a conflicting mutation after a pause until it goes through", async () => {
  const mutation = failingTimes(3, CONFLICT);
  const { outcome, waitedMs } = await settle(mutation.run);

  expect(outcome).toEqual({ status: "fulfilled", value: "registered" });
  expect(mutation.calls()).toBe(4);
  expect(waitedMs).toBeGreaterThan(0);
});

test.each([
  ["Convex's runtime", WRITE_RATE],
  ["Node", WRITE_RATE_IN_NODE],
])("retries a mutation refused for writing too much, as seen in %s", async (_label, cause) => {
  const mutation = failingTimes(3, cause);
  const { outcome } = await settle(mutation.run);

  expect(outcome).toEqual({ status: "fulfilled", value: "registered" });
  expect(mutation.calls()).toBe(4);
});

test("stops within 4 seconds with a ConvexError the person can read when Convex keeps refusing writes", async () => {
  const mutation = failingTimes(Number.POSITIVE_INFINITY, WRITE_RATE);
  const { outcome, waitedMs } = await settle(mutation.run);

  expect(outcome).toMatchObject({ status: "rejected", reason: { data: WRITE_RATE_MESSAGE } });
  expect(mutation.calls()).toBeGreaterThan(1);
  expect(waitedMs).toBeLessThanOrEqual(4_000);
});

test("work nobody is waiting on rejects with Convex's own refusal when time runs out", async () => {
  const { run } = failingTimes(Number.POSITIVE_INFINITY, WRITE_RATE);
  const outcome = Promise.allSettled([retryRefusedMutation(run)]);
  await vi.runAllTimersAsync();

  expect(itemAt(await outcome, 0)).toEqual({ status: "rejected", reason: WRITE_RATE });
});

test("stops within 4 seconds with a ConvexError the Participant can read when every retry conflicts", async () => {
  const mutation = failingTimes(Number.POSITIVE_INFINITY, CONFLICT);
  const { outcome, waitedMs } = await settle(mutation.run);

  expect(outcome).toMatchObject({ status: "rejected", reason: { data: WRITE_CONFLICT_MESSAGE } });
  expect(mutation.calls()).toBeGreaterThan(1);
  expect(waitedMs).toBeLessThanOrEqual(4_000);
});

test("starts no retry once slow attempts have used up the time", async () => {
  let calls = 0;

  const { outcome } = await settle(async () => {
    calls += 1;
    await vi.advanceTimersByTimeAsync(3_990);

    return await Promise.reject<string>(CONFLICT);
  });

  expect(outcome).toMatchObject({ status: "rejected", reason: { data: WRITE_CONFLICT_MESSAGE } });
  expect(calls).toBe(1);
});

test.each([
  ["a refusal", new ConvexError("This event is full")],
  ["a timeout, which may have committed", new Error("Function execution timed out")],
  [
    "a refusal that quotes a question named like Convex's own errors",
    new ConvexError("Too many writes per second is required"),
  ],
  [
    "a refusal that quotes a question named like a write conflict",
    new ConvexError("OptimisticConcurrencyControlFailure is required"),
  ],
  [
    "one mutation writing too many documents",
    new Error(
      JSON.stringify({
        code: "TooManyWrites",
        message: "Too many writes in a single function execution (limit: 16000)",
      }),
    ),
  ],
])("passes %s through without a retry", async (_label, cause) => {
  const mutation = failingTimes(1, cause);
  const { outcome } = await settle(mutation.run);

  expect(outcome).toEqual({ status: "rejected", reason: cause });
  expect(mutation.calls()).toBe(1);
});

test("an action rejects with the ConvexError, so the client shows its message", async () => {
  const { run } = failingTimes(Number.POSITIVE_INFINITY, CONFLICT);

  const action = Promise.allSettled([
    runConvexAction(
      Effect.promise(() => retryWriteConflicts(run)),
      () => new ConvexError("unreachable"),
    ),
  ]);

  await vi.runAllTimersAsync();

  expect(itemAt(await action, 0)).toMatchObject({ reason: { data: WRITE_CONFLICT_MESSAGE } });
});
