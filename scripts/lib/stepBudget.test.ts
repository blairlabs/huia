import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  defaultConcurrency,
  positiveIntegerFromEnv,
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
    variable: "BUDGET",
    message: `BUDGET must be a whole number of 1 or more, not "${raw}". Set it to such a number, or unset it to use the default.`,
  });
});
