import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  eventDateFromInput,
  eventDateToInput,
  eventSchedule,
  eventScheduleError,
  eventScheduleIsoStrings,
  formatEventSchedule,
  midnightEventSchedule,
  type EventSchedule,
} from "@/shared/event-schedule";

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

test("a date range keeps one space either side of the dash whatever ICU formats it", () => {
  vi.spyOn(Intl.DateTimeFormat.prototype, "formatRangeToParts").mockReturnValue([
    { type: "weekday", value: "Wednesday", source: "startRange" },
    { type: "literal", value: ", ", source: "startRange" },
    { type: "day", value: "18", source: "startRange" },
    { type: "literal", value: "\u2009\u2013\u2009", source: "shared" },
    { type: "weekday", value: "Friday", source: "endRange" },
    { type: "literal", value: ", ", source: "endRange" },
    { type: "day", value: "20", source: "endRange" },
    { type: "literal", value: "\u2009", source: "shared" },
    { type: "month", value: "November", source: "shared" },
    { type: "literal", value: "\u2009", source: "shared" },
    { type: "year", value: "2026", source: "shared" },
  ]);

  expect(when({ startDate: NOV_18, endDate: NOV_20 }, 2026)).toBe(
    "Wednesday, 18 \u2013 Friday, 20 November",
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

const NOON_UTC_2027_03_20 = 1_805_544_000_000;
const MIDNIGHT_2027_03_21 = Date.UTC(2027, 2, 21);

test("a non-midnight Event day moves to the day and time its page shows, stored at UTC midnight", () => {
  const legacy: EventSchedule[] = [
    { startDate: NOON_UTC_2027_03_20 },
    { startDate: NOON_UTC_2027_03_20, startTime: 1080 },
    { startDate: NOON_UTC_2027_03_20, startTime: 1080, endTime: 1290 },
    { startDate: NOON_UTC_2027_03_20, startTime: 600, endTime: 900 },
    {
      startDate: NOON_UTC_2027_03_20,
      endDate: NOON_UTC_2027_03_20 + 86_400_000,
      startTime: 1080,
      endTime: 60,
    },
  ];

  expect(midnightEventSchedule(legacy[2])).toEqual({
    startDate: MIDNIGHT_2027_03_21,
    endDate: undefined,
    startTime: 360,
    endTime: 570,
  });

  for (const schedule of legacy) {
    const normalized = midnightEventSchedule(schedule);

    expect(when(normalized)).toBe(when(schedule));
    expect(midnightEventSchedule(normalized)).toEqual(normalized);
  }
});

test("an Event day already at UTC midnight is left as stored", () => {
  const schedules: EventSchedule[] = [
    {},
    { startDate: MIDNIGHT_2027_03_21 },
    { startDate: MIDNIGHT_2027_03_21, startTime: 1080, endTime: 1439 },
    {
      startDate: MIDNIGHT_2027_03_21,
      endDate: MIDNIGHT_2027_03_21 + 86_400_000,
      startTime: 1080,
      endTime: 60,
    },
  ];

  for (const schedule of schedules) {
    expect(midnightEventSchedule(schedule)).toEqual(eventSchedule(schedule));
  }
});
