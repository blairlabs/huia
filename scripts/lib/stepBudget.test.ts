import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vite-plus/test";
import { defaultConcurrency, runLimited } from "./stepBudget.ts";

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
