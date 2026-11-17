import { describe, expect, it } from "vite-plus/test";
import { displayedPageCount } from "@/components/data-table/displayed-page-count";

describe("displayedPageCount", () => {
  it("uses the Event's page count when it covers the current page", () => {
    expect(displayedPageCount({ pageNumber: 2, pageCount: 3, canNext: true })).toBe(3);
  });

  it("never shows fewer pages than the current page and the one after it", () => {
    expect(displayedPageCount({ pageNumber: 2, pageCount: 2, canNext: true })).toBe(3);
    expect(displayedPageCount({ pageNumber: 3, pageCount: 2, canNext: false })).toBe(3);
  });

  it("shows no page count while searching", () => {
    expect(displayedPageCount({ pageNumber: 1, pageCount: null, canNext: true })).toBeNull();
  });
});
