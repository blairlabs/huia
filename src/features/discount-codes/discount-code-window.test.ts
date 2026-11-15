import { expect, test } from "vite-plus/test";
import {
  timestampFromInput,
  timestampToInput,
} from "@/features/discount-codes/discount-code-window";

test("an untouched date field keeps the stored timestamp to the millisecond", () => {
  const stored = Date.parse("2026-11-01T10:00:45.123Z");

  expect(timestampFromInput(timestampToInput(stored), stored)).toBe(stored);
});

test("an edited date field uses the minute the admin picked", () => {
  const stored = Date.parse("2026-11-01T10:00:45.123Z");
  const input = timestampToInput(stored);
  const edited = `${input.slice(0, -2)}${input.endsWith("05") ? "06" : "05"}`;

  expect(timestampFromInput(edited, stored)).toBe(Date.parse(edited));
});

test("clearing a date field removes the stored timestamp", () => {
  const stored = Date.parse("2026-11-01T10:00:45.123Z");

  expect(timestampFromInput("", stored)).toBeUndefined();
});
