import * as Result from "effect/Result";
import { expect, test } from "vite-plus/test";
import { InvalidHexColorError, normalizeHexColor } from "@/shared/color";

test("normalizeHexColor lowercases a full #rrggbb colour", () => {
  expect(normalizeHexColor("#AbCdEf")).toEqual(Result.succeed("#abcdef"));
});

test("normalizeHexColor returns InvalidHexColorError for colours that are not full #rrggbb hex", () => {
  for (const value of ["#abc", "aabbcc", " #aabbcc", "#aabbccdd", "#gggggg", ""]) {
    const normalized = normalizeHexColor(value);
    const failure = Result.isFailure(normalized) ? normalized.failure : null;

    expect(failure).toBeInstanceOf(InvalidHexColorError);
    expect(failure).toMatchObject({
      operation: "normalizeHexColor",
      reason: "NotSixDigitHex",
      value,
    });
  }
});
