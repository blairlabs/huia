import { Result } from "effect";
import { ConvexError } from "convex/values";
import { expect, test, vi } from "vite-plus/test";
import { ExportFetchRefused, fetchExportBatches, fetchExportPages } from "@/lib/export-fetch";
import type { ExportPageFetcher } from "@/lib/export-fetch";
import { runClientEffect } from "@/lib/run-client-effect";

function pagesOf(rows: number[], pageSize: number) {
  return vi.fn<ExportPageFetcher<number>>(({ cursor }) => {
    const start = Number(cursor ?? 0);
    const end = Math.min(start + pageSize, rows.length);

    return Promise.resolve({
      page: rows.slice(start, end),
      continueCursor: String(end),
      isDone: end === rows.length,
    });
  });
}

test("hands every page to onPage in order, following the cursor", async () => {
  const fetchPage = pagesOf([1, 2, 3, 4, 5], 2);
  const pages: number[][] = [];

  const fetched = await runClientEffect(fetchExportPages(fetchPage, 2, (page) => pages.push(page)));

  expect(Result.isSuccess(fetched)).toBe(true);
  expect(pages).toEqual([[1, 2], [3, 4], [5]]);
  expect(fetchPage.mock.calls.map(([options]) => options)).toEqual([
    { numItems: 2, cursor: null },
    { numItems: 2, cursor: "2" },
    { numItems: 2, cursor: "4" },
  ]);
});

test("a refused page stops the export with ExportFetchRefused", async () => {
  const refusal = new ConvexError("You no longer have access");
  const onPage = vi.fn<(page: number[]) => void>();

  const fetched = await runClientEffect(fetchExportPages(() => Promise.reject(refusal), 2, onPage));

  expect(Result.isFailure(fetched) && fetched.failure).toBeInstanceOf(ExportFetchRefused);
  expect(Result.isFailure(fetched) && fetched.failure).toMatchObject({
    operation: "fetchExportPages",
    cause: refusal,
  });
  expect(onPage).not.toHaveBeenCalled();
});

test("an unexpected page rejection rejects as a defect", async () => {
  const defect = new Error("Server error");

  await expect(
    runClientEffect(
      fetchExportPages(
        () => Promise.reject(defect),
        2,
        () => undefined,
      ),
    ),
  ).rejects.toBe(defect);
});

test("fetches batches one at a time and flattens them in order", async () => {
  const fetchBatch = vi.fn<(batch: string[]) => Promise<string[]>>((batch) =>
    Promise.resolve(batch.map((id) => id.toUpperCase())),
  );

  const fetched = await runClientEffect(fetchExportBatches(["a", "b", "c"], 2, fetchBatch));

  expect(fetched).toEqual(Result.succeed(["A", "B", "C"]));
  expect(fetchBatch.mock.calls).toEqual([[["a", "b"]], [["c"]]]);
});

test("a refused batch fails with ExportFetchRefused", async () => {
  const refusal = new ConvexError("Registration not found");

  const fetched = await runClientEffect(
    fetchExportBatches(["a"], 2, () => Promise.reject(refusal)),
  );

  expect(Result.isFailure(fetched) && fetched.failure).toMatchObject({
    operation: "fetchExportBatches",
    cause: refusal,
  });
});
