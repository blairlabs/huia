import { describe, expect, it } from "vite-plus/test";
import { describeTableCount } from "@/components/data-table/table-count";

const PEOPLE = { singular: "person", plural: "people" };

describe("describeTableCount", () => {
  it("names what the table shows against the whole set", () => {
    expect(describeTableCount({ rowsShown: 12, rowsTotal: 900, noun: PEOPLE })).toBe(
      "Showing 12 of 900 people",
    );
    expect(describeTableCount({ rowsShown: 50, rowsTotal: 900, noun: PEOPLE })).toBe(
      "Showing 50 of 900 people",
    );
    expect(describeTableCount({ rowsShown: 1, rowsTotal: 2, noun: PEOPLE })).toBe(
      "Showing 1 of 2 people",
    );
  });

  it("counts the matches rather than the page when a filter narrows the list", () => {
    expect(
      describeTableCount({ rowsShown: 50, rowsMatched: 120, rowsTotal: 900, noun: PEOPLE }),
    ).toBe("Showing 120 of 900 people");
    expect(describeTableCount({ rowsShown: 1, rowsMatched: 1, rowsTotal: 900, noun: PEOPLE })).toBe(
      "Showing 1 of 900 people",
    );
  });

  it("counts the page, not the matches, when nothing is filtered", () => {
    expect(describeTableCount({ rowsShown: 50, rowsTotal: 62, noun: PEOPLE })).toBe(
      "Showing 50 of 62 people",
    );
  });

  it("gives the total when the table already shows everything, including zero", () => {
    expect(describeTableCount({ rowsShown: 12, rowsTotal: 12, noun: PEOPLE })).toBe("12 people");
    expect(describeTableCount({ rowsShown: 1, rowsTotal: 1, noun: PEOPLE })).toBe("1 person");
    expect(describeTableCount({ rowsShown: 0, rowsTotal: 0, noun: PEOPLE })).toBe("0 people");
  });

  it("counts only the visible rows when the size of the set is unknown", () => {
    expect(describeTableCount({ rowsShown: 50, rowsTotal: null, noun: PEOPLE })).toBe(
      "Showing 50 people",
    );
    expect(describeTableCount({ rowsShown: 0, rowsTotal: null, noun: PEOPLE })).toBe(
      "Showing 0 people",
    );
  });

  it("discloses the cap when a capped list hides the rest of the set", () => {
    expect(
      describeTableCount({
        rowsShown: 50,
        rowsMatched: 500,
        rowsTotal: null,
        cappedRows: 500,
        noun: PEOPLE,
      }),
    ).toBe("Showing the first 500 people");
    expect(
      describeTableCount({
        rowsShown: 12,
        rowsMatched: 12,
        rowsTotal: null,
        cappedRows: 500,
        noun: PEOPLE,
      }),
    ).toBe("Showing 12 of the first 500 people");
  });
});
