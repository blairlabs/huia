import { expect, test } from "vite-plus/test";
import { testMaxWorkers } from "./testWorkers.ts";

test("a local run uses half the cores", () => {
  expect(testMaxWorkers({})).toBe("50%");
});

test("CI keeps Vitest's default", () => {
  expect(testMaxWorkers({ CI: "true" })).toBeUndefined();
  expect(testMaxWorkers({ CI: "1" })).toBeUndefined();
});

test("CI=false is a local run", () => {
  expect(testMaxWorkers({ CI: "false" })).toBe("50%");
});
