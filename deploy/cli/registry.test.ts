import { expect, test } from "vite-plus/test";
import { newerRelease } from "./registry.ts";

const tags = ["sha-abc1234", "v0.9.0", "v0.10.0", "v0.2.11", "latest"];

test("the newest release is chosen by version, ignoring development tags", () => {
  expect(newerRelease(tags, "v0.9.0")).toBe("v0.10.0");
  expect(newerRelease(["sha-abc1234"], "v0.9.0")).toBeNull();
});

test("an older release is never offered as an update", () => {
  expect(newerRelease(tags, "v0.10.0")).toBeNull();
  expect(newerRelease(tags, "v1.0.0")).toBeNull();
});
