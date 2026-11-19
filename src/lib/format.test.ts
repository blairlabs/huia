import { afterEach, expect, test, vi } from "vite-plus/test";
import { formatEventDates } from "@/lib/format";

const NOV_18 = Date.UTC(2026, 10, 18);
const DEC_31 = Date.UTC(2026, 11, 31);

function shown(schedule: { startDate: number }, timeZone: string) {
  return formatEventDates(schedule, timeZone).replaceAll(/\s/gu, " ");
}

afterEach(() => {
  vi.useRealTimers();
});

test("an event in the organisation's current year hides the year", () => {
  vi.setSystemTime(new Date("2026-11-20T00:00:00Z"));

  expect(shown({ startDate: NOV_18 }, "Pacific/Auckland")).toBe("Wednesday, 18 November");
});

test("an event outside the organisation's current year keeps the year", () => {
  vi.setSystemTime(new Date("2027-06-01T00:00:00Z"));

  expect(shown({ startDate: NOV_18 }, "Pacific/Auckland")).toBe("Wednesday, 18 November 2026");
});

test("the hidden year follows the organisation time zone across New Year", () => {
  vi.setSystemTime(new Date("2026-12-31T12:00:00Z"));

  expect(shown({ startDate: DEC_31 }, "Pacific/Auckland")).toBe("Thursday, 31 December 2026");
  expect(shown({ startDate: DEC_31 }, "Pacific/Honolulu")).toBe("Thursday, 31 December");
});
