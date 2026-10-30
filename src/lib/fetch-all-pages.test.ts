import { describe, expect, it } from "vitest";
import { fetchAllPages } from "./fetch-all-pages";

const PAGES = [
  { page: [1, 2], continueCursor: "next", isDone: false },
  { page: [3], continueCursor: "", isDone: true },
];

describe("fetchAllPages", () => {
  it("follows the cursor until the final page so no results are dropped", async () => {
    let index = 0;
    const cursors: Array<string | null> = [];

    const rows = await fetchAllPages((cursor) => {
      cursors.push(cursor);

      return Promise.resolve(PAGES[index++]);
    });

    expect(rows).toEqual([1, 2, 3]);
    expect(cursors).toEqual([null, "next"]);
  });

  it("reports progress after each page", async () => {
    let index = 0;
    const counts: number[] = [];

    await fetchAllPages(
      () => Promise.resolve(PAGES[index++]),
      (rows) => counts.push(rows.length),
    );

    expect(counts).toEqual([2, 3]);
  });
});
