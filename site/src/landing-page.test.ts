// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

const root = new URL("../..", import.meta.url);
describe("landing page", () => {
  it("renders a 1200 by 630 open graph image", () => {
    execFileSync(
      process.execPath,
      ["--experimental-strip-types", "site/src/render-open-graph-image.ts"],
      { cwd: fileURLToPath(root), stdio: "pipe" },
    );
    const png = readFileSync(new URL("../public/og.png", import.meta.url));
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  }, 30_000);
});
