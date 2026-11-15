import { describe, expect, it } from "vite-plus/test";
import { parseCents, parseDecimal, parseWholeNumber } from "@/shared/numeric-input";

describe.each([
  [
    "",
    { ok: false, reason: "empty" },
    { ok: false, reason: "empty" },
    { ok: false, reason: "empty" },
  ],
  [
    "-",
    { ok: false, reason: "not-a-number" },
    { ok: false, reason: "not-a-number" },
    { ok: false, reason: "not-a-number" },
  ],
  [
    "-1",
    { ok: false, reason: "negative" },
    { ok: false, reason: "negative" },
    { ok: false, reason: "negative" },
  ],
  ["0.4", { ok: true, value: 0.4 }, { ok: false, reason: "not-whole" }, { ok: true, value: 40 }],
  [
    "1e2",
    { ok: false, reason: "not-a-number" },
    { ok: false, reason: "not-a-number" },
    { ok: false, reason: "not-a-number" },
  ],
  ["1.5", { ok: true, value: 1.5 }, { ok: false, reason: "not-whole" }, { ok: true, value: 150 }],
])("%j", (input, decimal, wholeNumber, cents) => {
  it("parses as a decimal", () => expect(parseDecimal(input)).toEqual(decimal));

  it("parses as a whole number", () => expect(parseWholeNumber(input)).toEqual(wholeNumber));

  it("parses as cents", () => expect(parseCents(input)).toEqual(cents));
});

describe("numeric input", () => {
  it("ignores surrounding whitespace", () => {
    expect(parseWholeNumber(" 3 ")).toEqual({ ok: true, value: 3 });
  });

  it("rejects whitespace alone as empty", () => {
    expect(parseDecimal("   ")).toEqual({ ok: false, reason: "empty" });
  });

  it("rejects text, hex and infinity", () => {
    for (const input of ["abc", "0x10", "Infinity", "1,000", "1.2.3"]) {
      expect(parseDecimal(input)).toEqual({ ok: false, reason: "not-a-number" });
    }
  });

  it("rejects a decimal too large to represent", () => {
    expect(parseDecimal("9".repeat(309))).toEqual({ ok: false, reason: "not-a-number" });
  });

  it("rejects negative zero", () => {
    expect(parseDecimal("-0")).toEqual({ ok: false, reason: "negative" });
  });

  it("rounds cents to the nearest cent", () => {
    expect(parseCents("19.999")).toEqual({ ok: true, value: 2_000 });
    expect(parseCents("0.30000000000000004")).toEqual({ ok: true, value: 30 });
  });
});
