import { expect, test } from "vite-plus/test";
import { isReorderOf } from "@/convex/lib/reorder";

test("a reorder must name every current id exactly once", () => {
  expect(isReorderOf(["b", "a", "c"], ["a", "b", "c"])).toBe(true);
  expect(isReorderOf(["a", "b"], ["a", "b", "c"])).toBe(false);
  expect(isReorderOf(["a", "b", "b"], ["a", "b", "c"])).toBe(false);
  expect(isReorderOf(["a", "b", "d"], ["a", "b", "c"])).toBe(false);
  expect(isReorderOf([], [])).toBe(true);
});
