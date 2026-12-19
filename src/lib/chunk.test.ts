import { describe, expect, it } from "vite-plus/test";
import { chunk, fetchInChunks } from "@/lib/chunk";

describe("chunk", () => {
  it.each([0, -1, 1.5, Infinity, Number.NaN])(
    "rejects an invalid internal chunk size of %s",
    (size) => {
      expect(() => chunk([1, 2], size)).toThrow(/^Chunk size must be a positive integer$/);
    },
  );
});

describe("fetchInChunks", () => {
  it("fetches each chunk in order and joins the results", async () => {
    const calls: number[][] = [];

    const rows = await fetchInChunks([1, 2, 3, 4, 5], 2, async (batch) => {
      calls.push(batch);

      return await Promise.resolve(batch.map((item) => item * 10));
    });

    expect(calls).toEqual([[1, 2], [3, 4], [5]]);
    expect(rows).toEqual([10, 20, 30, 40, 50]);
  });
});
