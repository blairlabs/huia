import { expect, test } from "vite-plus/test";
import {
  timestampFromInput,
  timestampToInput,
} from "@/features/discount-codes/discount-code-window";

const TIME_ZONE = "America/New_York";

test("an untouched date field keeps the stored timestamp to the millisecond", () => {
  const stored = Date.parse("2026-11-01T10:00:45.123Z");

  expect(timestampFromInput(timestampToInput(stored, TIME_ZONE), TIME_ZONE, stored)).toBe(stored);
});

test("an edited date field uses the minute the admin picked", () => {
  const stored = Date.parse("2026-11-01T10:00:45.123Z");

  expect(timestampFromInput("2026-11-01T05:05", TIME_ZONE, stored)).toBe(
    Date.parse("2026-11-01T10:05:00Z"),
  );
});

test("clearing a date field removes the stored timestamp", () => {
  const stored = Date.parse("2026-11-01T10:00:45.123Z");

  expect(timestampFromInput("", TIME_ZONE, stored)).toBeUndefined();
});
