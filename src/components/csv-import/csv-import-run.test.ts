import { ConvexReactClient } from "convex/react";
import { ConvexError } from "convex/values";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { runCsvImport } from "@/components/csv-import/csv-import-run";
import { csvImportReducer } from "@/components/csv-import/csv-import-state";
import type {
  CsvImportBatchResult,
  CsvImportState,
} from "@/components/csv-import/csv-import-state";
import { toastManager } from "@/components/ui/toast";

async function importTwoBatches(runBatch: (rows: string[]) => Promise<CsvImportBatchResult>) {
  const report = vi.fn<(cause: unknown) => void>();
  const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");
  const convex = new ConvexReactClient("https://example.convex.cloud");

  vi.spyOn(convex, "mutation").mockResolvedValue("audit-1");

  onTestFinished(async () => {
    add.mockRestore();
    await convex.close();
  });

  let state: CsvImportState<string> = {
    kind: "parsed-mapped",
    csv: "people.csv",
    progress: { total: 2, processed: 0, imported: 0 },
  };

  await runCsvImport(convex, ["Ada", "Grace"], {
    runBatch,
    batchSize: 1,
    describeImported: (count) => `${count} waitlist entry`,
    importErrorFallback: "Could not import waitlist.",
    dispatch: (event) => {
      state = csvImportReducer(state, event);
    },
    clearFile: () => {},
    report,
  });

  return { add, report, state };
}

test("a refused batch shows the refusal and aborts the import without a report", async () => {
  const { add, report, state } = await importTwoBatches((rows) =>
    rows.includes("Ada")
      ? Promise.resolve({ imported: 1, failed: [] })
      : Promise.reject(new ConvexError("Registration has closed.")),
  );

  expect(add).toHaveBeenCalledExactlyOnceWith({
    type: "error",
    title:
      "Registration has closed. Before the error, imported 1 waitlist entry and failed 0 row(s). Check which rows were imported before you import the file again.",
  });
  expect(state).toMatchObject({ kind: "partial-failure", csv: null, mapped: false });
  expect(report).not.toHaveBeenCalled();
});

test("a crashed batch aborts the import with one report", async () => {
  const crash = new Error("Failed to fetch");
  const { add, report, state } = await importTwoBatches(() => Promise.reject(crash));

  expect(add).toHaveBeenCalledExactlyOnceWith({
    type: "error",
    title:
      "Could not import waitlist. No rows were imported before the error. Import the file again.",
  });
  expect(state).toMatchObject({ kind: "partial-failure", csv: "people.csv", mapped: true });
  expect(report).toHaveBeenCalledExactlyOnceWith(crash);
});
