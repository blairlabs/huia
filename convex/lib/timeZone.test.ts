import { expect, test } from "vitest";
import { canonicalTimeZone, isValidTimeZone, todayInTimeZone } from "./timeZone";

test("today follows the zone's calendar day, not UTC", () => {
  // 23:00 on 1 January in Auckland (UTC+13 during daylight saving).
  expect(todayInTimeZone("Pacific/Auckland", Date.UTC(2026, 0, 1, 10))).toBe(Date.UTC(2026, 0, 1));
  // 00:01 on 2 January in Auckland.
  expect(todayInTimeZone("Pacific/Auckland", Date.UTC(2026, 0, 1, 11, 1))).toBe(
    Date.UTC(2026, 0, 2),
  );
});

test("today stays correct across a daylight saving change", () => {
  // Auckland is UTC+12 in July.
  expect(todayInTimeZone("Pacific/Auckland", Date.UTC(2026, 6, 1, 11, 59))).toBe(
    Date.UTC(2026, 6, 1),
  );
  expect(todayInTimeZone("Pacific/Auckland", Date.UTC(2026, 6, 1, 12))).toBe(Date.UTC(2026, 6, 2));
});

test("an unknown zone falls back to the default", () => {
  const now = Date.UTC(2026, 0, 1, 10);

  expect(todayInTimeZone("Not/AZone", now)).toBe(todayInTimeZone("Pacific/Auckland", now));
});

test("zone identifiers are validated and canonicalised", () => {
  expect(isValidTimeZone("Pacific/Auckland")).toBe(true);
  expect(isValidTimeZone("Not/AZone")).toBe(false);
  expect(isValidTimeZone("")).toBe(false);
  expect(canonicalTimeZone("utc")).toBe("UTC");
  expect(canonicalTimeZone("Not/AZone")).toBeUndefined();
});
