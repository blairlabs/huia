import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  eventDateFromInput,
  eventDateToInput,
  eventScheduleError,
  eventScheduleIsoStrings,
  formatEventSchedule,
} from "@/shared/event-schedule";
import type { EventSchedule } from "@/shared/event-schedule";

function when(schedule: EventSchedule, currentYear?: number) {
  return formatEventSchedule(schedule, currentYear);
}

afterEach(() => {
  vi.restoreAllMocks();
});

const NOV_18 = Date.UTC(2026, 10, 18);
const NOV_19 = Date.UTC(2026, 10, 19);
const NOV_20 = Date.UTC(2026, 10, 20);

test("an all-day Event shows only its dates", () => {
  expect(when({ startDate: NOV_18 })).toBe("Wednesday, 18 November 2026");
  expect(when({ startDate: NOV_18, endDate: NOV_20 })).toBe(
    "Wednesday, 18 – Friday, 20 November 2026",
  );
  expect(when({})).toBeNull();
});

test("a timed Event shows its org-local wall-clock times", () => {
  expect(when({ startDate: NOV_18, startTime: 19 * 60 })).toBe(
    "Wednesday, 18 November 2026 at 7:00 pm",
  );
  expect(when({ startDate: NOV_18, startTime: 19 * 60, endTime: 21 * 60 + 30 })).toBe(
    "Wednesday, 18 November 2026, 7:00 – 9:30 pm",
  );
});

test("a timed Event that runs past midnight shows both days", () => {
  expect(when({ startDate: NOV_18, endDate: NOV_19, startTime: 19 * 60, endTime: 120 })).toBe(
    "Wednesday, 18 November 2026 at 7:00 pm – Thursday, 19 November 2026 at 2:00 am",
  );
  expect(when({ startDate: NOV_18, endDate: NOV_19, startTime: 19 * 60 })).toBe(
    "Wednesday, 18 November 2026 at 7:00 pm – Thursday, 19 November 2026",
  );
});

test("the current calendar year is omitted from an event date", () => {
  expect(when({ startDate: NOV_18 }, 2026)).toBe("Wednesday, 18 November");
  expect(when({ startDate: NOV_18, endDate: NOV_20 }, 2026)).toBe(
    "Wednesday, 18 – Friday, 20 November",
  );
  expect(when({ startDate: NOV_18, startTime: 19 * 60 }, 2026)).toBe(
    "Wednesday, 18 November at 7:00 pm",
  );
  expect(when({ startDate: NOV_18, startTime: 19 * 60, endTime: 21 * 60 + 30 }, 2026)).toBe(
    "Wednesday, 18 November, 7:00 – 9:30 pm",
  );
  expect(when({ startDate: NOV_18, endDate: NOV_19, startTime: 19 * 60, endTime: 120 }, 2026)).toBe(
    "Wednesday, 18 November at 7:00 pm – Thursday, 19 November at 2:00 am",
  );
  expect(when({ startDate: NOV_18, endDate: NOV_19, startTime: 19 * 60 }, 2026)).toBe(
    "Wednesday, 18 November at 7:00 pm – Thursday, 19 November",
  );
});

test("another calendar year stays on an event date", () => {
  expect(when({ startDate: NOV_18 }, 2025)).toBe("Wednesday, 18 November 2026");
  expect(when({ startDate: NOV_18 }, 2027)).toBe("Wednesday, 18 November 2026");

  const DEC_31 = Date.UTC(2026, 11, 31);
  const JAN_1 = Date.UTC(2027, 0, 1);

  expect(when({ startDate: DEC_31, endDate: JAN_1 }, 2026)).toBe(
    "Thursday, 31 December – Friday, 1 January 2027",
  );
  expect(when({ startDate: DEC_31, endDate: JAN_1 }, 2027)).toBe(
    "Thursday, 31 December 2026 – Friday, 1 January",
  );
  expect(when({ startDate: DEC_31, endDate: JAN_1 }, 2024)).toBe(
    "Thursday, 31 December 2026 – Friday, 1 January 2027",
  );
  expect(when({ startDate: DEC_31, endDate: JAN_1, startTime: 19 * 60, endTime: 120 }, 2026)).toBe(
    "Thursday, 31 December at 7:00 pm – Friday, 1 January 2027 at 2:00 am",
  );
});

test("an end time can be earlier than the start time only on a later day", () => {
  expect(
    eventScheduleError({ startDate: NOV_18, startTime: 19 * 60, endTime: 120 }, "endTime")?.message,
  ).toMatch("End time must be after the start time");
  expect(
    eventScheduleError(
      { startDate: NOV_18, endDate: NOV_19, startTime: 19 * 60, endTime: 120 },
      "endTime",
    ),
  ).toBeUndefined();
});

test("the runtime's ICU does not choose the wording", () => {
  vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts").mockReturnValue([
    { type: "literal", value: "ICU wording" },
  ]);
  vi.spyOn(Intl.DateTimeFormat.prototype, "formatRangeToParts").mockReturnValue([
    { type: "literal", value: "ICU wording", source: "shared" },
  ]);

  expect(when({ startDate: NOV_18, endDate: NOV_20 }, 2026)).toBe(
    "Wednesday, 18 \u2013 Friday, 20 November",
  );
  expect(when({ startDate: NOV_18, startTime: 19 * 60 }, 2026)).toBe(
    "Wednesday, 18 November at 7:00 pm",
  );
  expect(when({ startDate: NOV_18, startTime: 19 * 60, endTime: 21 * 60 + 30 }, 2026)).toBe(
    "Wednesday, 18 November, 7:00 \u2013 9:30 pm",
  );
});

test("a date range within one year names the year once", () => {
  const SEP_30 = Date.UTC(2026, 8, 30);
  const OCT_1 = Date.UTC(2026, 9, 1);

  expect(when({ startDate: SEP_30, endDate: OCT_1 })).toBe(
    "Wednesday, 30 September – Thursday, 1 October 2026",
  );
  expect(when({ startDate: SEP_30, endDate: OCT_1 }, 2026)).toBe(
    "Wednesday, 30 September – Thursday, 1 October",
  );
});

test("a time range names am and pm once unless it crosses noon, and noon and midnight read as 12", () => {
  expect(when({ startDate: NOV_18, startTime: 0, endTime: 11 * 60 + 59 }, 2026)).toBe(
    "Wednesday, 18 November, 12:00 – 11:59 am",
  );
  expect(when({ startDate: NOV_18, startTime: 9 * 60, endTime: 12 * 60 }, 2026)).toBe(
    "Wednesday, 18 November, 9:00 am – 12:00 pm",
  );
});

test("an event day round-trips through YYYY-MM-DD for every four-digit year, including 1970-01-01 and 0050", () => {
  for (const day of ["1970-01-01", "0050-06-01", "0000-01-01", "2028-02-29", "9999-12-31"]) {
    const stored = eventDateFromInput(day);

    expect(stored).toBeDefined();
    expect(eventDateToInput(stored)).toBe(day);
  }

  expect(eventDateFromInput("0050-06-01")).toBe(-60_576_249_600_000);
  expect(eventScheduleIsoStrings({ startDate: 0, startTime: 0 })).toEqual({
    startDate: "1970-01-01",
    endDate: null,
    startTime: "00:00",
    endTime: null,
  });
});
