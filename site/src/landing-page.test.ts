// @vitest-environment node
import { describe, expect, it } from "vite-plus/test";
import { renderOpenGraphPng } from "./render-open-graph-image";

describe("landing page", () => {
  it("renders a 1200 by 630 open graph image", async () => {
    const png = Buffer.from(await renderOpenGraphPng());

    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});
