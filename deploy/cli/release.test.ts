import { expect, test } from "vite-plus/test";
import { parseRelease } from "./release.ts";

test("a release pinned by digest keeps its tag for display", () => {
  expect(parseRelease("v1.2.3@sha256:abc\n")).toEqual({
    tag: "v1.2.3",
    ref: "v1.2.3@sha256:abc",
  });
  expect(parseRelease("v1.2.3")).toEqual({ tag: "v1.2.3", ref: "v1.2.3" });
});
