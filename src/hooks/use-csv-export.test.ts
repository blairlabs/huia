import { Result } from "effect";
import { act } from "react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { useCsvExport } from "@/hooks/use-csv-export";
import { buildCsvTable, parseCsvFile } from "@/lib/csv";
import { TestFileReader } from "@/lib/csv-test-helper";
import { renderHook } from "@/lib/render-hook-test-helper";
import { itemAt } from "@/shared/item-at-test-helper";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stubs the browser's file download and returns the blobs it was handed. */
function stubDownloads() {
  const blobs: Blob[] = [];

  vi.stubGlobal("URL", {
    createObjectURL: (blob: Blob) => {
      blobs.push(blob);

      return "blob:export";
    },
    revokeObjectURL: () => {},
  });
  vi.stubGlobal("document", { createElement: () => ({ click: () => {} }) });

  return blobs;
}

test("exports several pages as a file that parses back into the same rows", async () => {
  vi.stubGlobal("FileReader", TestFileReader);
  const blobs = stubDownloads();
  const headers = ["Name", "Email", "Notification error"];

  const pages = [
    [
      ["Ada", "ada@example.com", "Bounced"],
      ["Grace", "grace@example.com", ""],
    ],
    [["Alan", "alan@example.com", "Mailbox full"]],
    [["Edsger", "edsger@example.com", ""]],
  ];

  const csvExport = renderHook(() =>
    useCsvExport<string[], string>({
      fetchPage: ({ cursor }) => {
        const index = Number(cursor ?? 0);

        return Promise.resolve({
          page: itemAt(pages, index),
          isDone: index === pages.length - 1,
          continueCursor: String(index + 1),
        });
      },
      buildCsv: (rows, options) => buildCsvTable(headers, rows, options),
      filename: "waitlist.csv",
      errorMessages: { all: "Export failed", selected: "Export failed" },
    }),
  );

  await act(() => csvExport.current().exportAll());

  const parsed = await parseCsvFile(new File([itemAt(blobs, 0)], "waitlist.csv"));

  expect(parsed).toEqual(Result.succeed({ filename: "waitlist.csv", headers, rows: pages.flat() }));
});
