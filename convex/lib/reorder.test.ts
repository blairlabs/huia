import { expect, test } from "vite-plus/test";
import { isReorderOf, reorderMismatchMessage } from "@/convex/lib/reorder";

test("a reorder must name every current id exactly once", () => {
  expect(isReorderOf(["b", "a", "c"], ["a", "b", "c"])).toBe(true);
  expect(isReorderOf(["a", "b"], ["a", "b", "c"])).toBe(false);
  expect(isReorderOf(["a", "b", "b"], ["a", "b", "c"])).toBe(false);
  expect(isReorderOf(["a", "b", "d"], ["a", "b", "c"])).toBe(false);
  expect(isReorderOf([], [])).toBe(true);
});

test("a reorder mismatch names the missing, unexpected and repeated ids", () => {
  expect(reorderMismatchMessage("ids", "item", ["b", "a"], ["a", "b"])).toBeNull();
  expect(reorderMismatchMessage("ids", "item", ["a", "a", "d"], ["a", "b", "c"])).toBe(
    "ids must list every item once: missing [b, c]; unexpected [d]; repeated [a]",
  );
});
