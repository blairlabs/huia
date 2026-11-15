import { expect, test } from "vite-plus/test";
import {
  canonicalTimeZone,
  isValidTimeZone,
  todayInTimeZone,
  zonedWallClockToInstant,
} from "@/shared/time-zone";

test("today follows the zone's calendar day, not UTC", () => {
  expect(todayInTimeZone("Pacific/Auckland", Date.UTC(2026, 0, 1, 10))).toBe(Date.UTC(2026, 0, 1));
  expect(todayInTimeZone("Pacific/Auckland", Date.UTC(2026, 0, 1, 11, 1))).toBe(
    Date.UTC(2026, 0, 2),
  );
});

test("today stays correct across a daylight saving change", () => {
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

test("a wall-clock time converts to the instant it names in that zone", () => {
  expect(zonedWallClockToInstant(Date.UTC(2026, 0, 15, 9), "Pacific/Auckland")).toBe(
    Date.UTC(2026, 0, 14, 20),
  );
  expect(zonedWallClockToInstant(Date.UTC(2026, 6, 15, 9), "Pacific/Auckland")).toBe(
    Date.UTC(2026, 6, 14, 21),
  );
  expect(zonedWallClockToInstant(Date.UTC(2026, 6, 15, 9), "America/New_York")).toBe(
    Date.UTC(2026, 6, 15, 13),
  );
});
