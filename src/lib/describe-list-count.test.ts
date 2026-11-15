import { describe, expect, it } from "vite-plus/test";
import { describeFilteredListCount, describeListCount } from "@/lib/describe-list-count";

const PEOPLE = { singular: "person", plural: "people" };

function list(rows: number, total: number | null, truncated = false) {
  return { rows: Array.from({ length: rows }, (_, index) => index), total, truncated };
}

describe("describeListCount", () => {
  it("counts a complete list", () => {
    expect(describeListCount(list(0, 0), PEOPLE)).toBe("0 people");
    expect(describeListCount(list(1, 1), PEOPLE)).toBe("1 person");
    expect(describeListCount(list(12, 12), PEOPLE)).toBe("12 people");
  });

  it("reports the total under the cap", () => {
    expect(describeListCount(list(500, 900, true), PEOPLE)).toBe("Showing 500 of 900 people");
  });

  it("names the loaded page when the total is unknown", () => {
    expect(describeListCount(list(500, null, true), PEOPLE)).toBe("Showing the first 500 people");
  });
});

describe("describeFilteredListCount", () => {
  it("compares matches with the real total when the list is complete", () => {
    expect(describeFilteredListCount(list(900, 900), 12, PEOPLE)).toBe("Showing 12 of 900 people");
    expect(describeFilteredListCount(list(1, 1), 1, PEOPLE)).toBe("Showing 1 of 1 person");
  });

  it("keeps a capped page from posing as the organisation", () => {
    expect(describeFilteredListCount(list(500, 900, true), 12, PEOPLE)).toBe(
      "Showing 12 matching people from the first 500 (900 in total)",
    );
    expect(describeFilteredListCount(list(500, 900, true), 1, PEOPLE)).toBe(
      "Showing 1 matching person from the first 500 (900 in total)",
    );
  });

  it("names the loaded page when the total is unknown", () => {
    expect(describeFilteredListCount(list(500, null, true), 12, PEOPLE)).toBe(
      "Showing 12 matching people from the first 500",
    );
  });
});
