import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  formatCalendarDay,
  formatDateTime,
  formatEventDates,
  formatMonthShort,
  formatPickerDate,
} from "@/lib/format";
import type { EventSchedule } from "@/shared/event-schedule";

const NOV_18 = Date.UTC(2026, 10, 18);
const NOV_19 = Date.UTC(2026, 10, 19);
const DEC_31 = Date.UTC(2026, 11, 31);

function shown(schedule: EventSchedule, timeZone: string) {
  return formatEventDates(schedule, timeZone);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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

test("each schedule and time zone keeps its own text", () => {
  vi.setSystemTime(new Date("2026-11-20T00:00:00Z"));

  expect(shown({ startDate: NOV_18 }, "Pacific/Auckland")).toBe("Wednesday, 18 November");
  expect(shown({ startDate: DEC_31 }, "Pacific/Auckland")).toBe("Thursday, 31 December");
  expect(shown({ startDate: NOV_18, startTime: 1050 }, "Pacific/Auckland")).toBe(
    "Wednesday, 18 November at 5:30 pm",
  );
  expect(shown({ startDate: NOV_18 }, "Pacific/Auckland")).toBe("Wednesday, 18 November");
});

test("a date range keeps the spacing the client and the server both produce", () => {
  vi.setSystemTime(new Date("2026-11-20T00:00:00Z"));

  expect(shown({ startDate: NOV_18, endDate: NOV_19 }, "Pacific/Auckland")).toBe(
    "Wednesday, 18 – Thursday, 19 November",
  );
  expect(shown({ startDate: NOV_18, startTime: 1050, endTime: 21 * 60 }, "Pacific/Auckland")).toBe(
    "Wednesday, 18 November, 5:30 – 9:00 pm",
  );
});

test("a timestamp reads as a date and 12-hour time in the given time zone", () => {
  const instant = Date.UTC(2026, 8, 17, 12, 5);

  expect(formatDateTime(instant, "Pacific/Auckland")).toBe("18 Sept 2026, 12:05 am");
  expect(formatDateTime(instant, "UTC")).toBe("17 Sept 2026, 12:05 pm");
});

test("the runtime's ICU does not choose the wording of short dates", () => {
  const formatter: { readonly format: unknown } = Intl.DateTimeFormat.prototype;

  vi.spyOn(formatter, "format", "get").mockReturnValue(() => "ICU wording");

  expect(formatDateTime(Date.UTC(2026, 8, 17, 12, 5), "UTC")).toBe("17 Sept 2026, 12:05 pm");
  expect(formatCalendarDay(Date.UTC(2026, 8, 17))).toBe("17 Sept");
  expect(formatMonthShort(new Date(2026, 8, 17))).toBe("Sept");
  expect(formatPickerDate(new Date(2026, 8, 17))).toBe("17 Sept 2026");
});
