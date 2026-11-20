import { expect, test } from "vite-plus/test";
import { newestRelease } from "./registry.ts";

test("the newest release is chosen by version, ignoring development tags", () => {
  expect(newestRelease(["sha-abc1234", "v0.9.0", "v0.10.0", "v0.2.11", "latest"])).toBe("v0.10.0");
  expect(newestRelease(["sha-abc1234"])).toBeNull();
});
