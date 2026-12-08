import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  eventDateFromInput,
  eventDateToInput,
  eventScheduleError,
  eventScheduleIsoStrings,
  eventTimeFromInput,
  eventTimeToInput,
  formatEventSchedule,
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

function scheduleFromIsoStrings(
  strings: ReturnType<typeof eventScheduleIsoStrings>,
): EventSchedule {
  return {
    startDate: strings.startDate === null ? undefined : eventDateFromInput(strings.startDate),
    endDate: strings.endDate === null ? undefined : eventDateFromInput(strings.endDate),
    startTime: strings.startTime === null ? undefined : eventTimeFromInput(strings.startTime),
    endTime: strings.endTime === null ? undefined : eventTimeFromInput(strings.endTime),
  };
}

const NOON_UTC_2027_03_20 = 1_805_544_000_000;

test("an Event saved with a non-midnight start date reports the day and time its page shows", () => {
  const legacy: EventSchedule[] = [
    { startDate: NOON_UTC_2027_03_20, startTime: 1080 },
    { startDate: NOON_UTC_2027_03_20, startTime: 1080, endTime: 1290 },
    { startDate: NOON_UTC_2027_03_20, startTime: 600, endTime: 900 },
    {
      startDate: NOON_UTC_2027_03_20,
      endDate: NOON_UTC_2027_03_20 + 86_400_000,
      startTime: 1080,
      endTime: 60,
    },
    { startDate: NOON_UTC_2027_03_20 },
  ];

  expect(eventScheduleIsoStrings(legacy[1])).toEqual({
    startDate: "2027-03-21",
    endDate: null,
    startTime: "06:00",
    endTime: "09:30",
  });

  for (const schedule of legacy) {
    expect(when(scheduleFromIsoStrings(eventScheduleIsoStrings(schedule)))).toBe(when(schedule));
  }
});

test("an Event stored at UTC midnight reports each stored field as it is", () => {
  const day = Date.UTC(2027, 2, 20);
  const nextDay = Date.UTC(2027, 2, 22);

  const schedules: EventSchedule[] = [
    {},
    { startDate: day },
    { startDate: day, endDate: nextDay },
    { startDate: day, startTime: 0 },
    { startDate: day, startTime: 1080, endTime: 1439 },
    { startDate: day, endDate: nextDay, startTime: 1080, endTime: 60 },
    { startDate: day, endDate: day, startTime: 540, endTime: 1020 },
  ];

  for (const schedule of schedules) {
    expect(eventScheduleIsoStrings(schedule)).toEqual({
      startDate: schedule.startDate === undefined ? null : eventDateToInput(schedule.startDate),
      endDate: schedule.endDate === undefined ? null : eventDateToInput(schedule.endDate),
      startTime: schedule.startTime === undefined ? null : eventTimeToInput(schedule.startTime),
      endTime: schedule.endTime === undefined ? null : eventTimeToInput(schedule.endTime),
    });
  }
});
