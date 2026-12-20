import { setTimeout as sleep } from "node:timers/promises";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  defaultConcurrency,
  positiveIntegerFromEnv,
  runLimited,
  InvalidEnvIntegerError,
} from "./stepBudget.ts";

const GiB = 1024 ** 3;

test("a small VM short on memory runs one step at a time", () => {
  expect(defaultConcurrency(8, 5 * GiB)).toBe(1);
});

test("the budget is one step per two cores and per 6 GiB, whichever is lower", () => {
  expect(defaultConcurrency(12, 32 * GiB)).toBe(5);
  expect(defaultConcurrency(4, 64 * GiB)).toBe(2);
});

test("a single core with no spare memory still runs one step", () => {
  expect(defaultConcurrency(1, 0)).toBe(1);
});

test("never runs more than the limit at once and keeps results in order", async () => {
  let running = 0;
  let peak = 0;

  const results = await runLimited([30, 10, 20, 5, 15], 2, async (ms) => {
    running += 1;
    peak = Math.max(peak, running);
    await sleep(ms);
    running -= 1;

    return ms;
  });

  expect(peak).toBe(2);
  expect(results).toEqual([30, 10, 20, 5, 15]);
});

test("an unset or empty variable uses the fallback", () => {
  expect(positiveIntegerFromEnv("BUDGET", 4, {})).toEqual(Result.succeed(4));
  expect(positiveIntegerFromEnv("BUDGET", 4, { BUDGET: "" })).toEqual(Result.succeed(4));
});

test("a positive whole number is read from the environment", () => {
  expect(positiveIntegerFromEnv("BUDGET", 4, { BUDGET: "7" })).toEqual(Result.succeed(7));
});

test.each(["0", "-2", "1.5", "many"])("%s is reported as an invalid variable", (raw) => {
  const failure = Result.getOrThrow(
    Result.flip(positiveIntegerFromEnv("BUDGET", 4, { BUDGET: raw })),
  );

  expect(failure).toBeInstanceOf(InvalidEnvIntegerError);
  expect(failure).toMatchObject({
    reason: "NotPositiveInteger",
    name: "BUDGET",
    message: `BUDGET must be a whole number of 1 or more, not "${raw}". Set it to such a number, or unset it to use the default.`,
  });
});
