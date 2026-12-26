import { expect, test } from "vite-plus/test";
import { testMaxWorkers } from "./testWorkers.ts";

test("a local run uses half the cores", () => {
  expect(testMaxWorkers({})).toBe("50%");
});

test("CI keeps Vitest's default", () => {
  expect(testMaxWorkers({ CI: "true" })).toBeUndefined();
});

test("HUIA_TEST_WORKERS overrides the default locally and in CI", () => {
  expect(testMaxWorkers({ HUIA_TEST_WORKERS: "3" })).toBe("3");
  expect(testMaxWorkers({ CI: "true", HUIA_TEST_WORKERS: "75%" })).toBe("75%");
});

test("an empty HUIA_TEST_WORKERS is ignored", () => {
  expect(testMaxWorkers({ HUIA_TEST_WORKERS: " " })).toBe("50%");
});
