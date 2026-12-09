import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  eventDateFromInput,
  eventDateToInput,
  eventSchedule,
  eventScheduleError,
  eventScheduleIsoStrings,
  formatEventSchedule,
  midnightEventSchedule,
  needsMidnightEventSchedule,
  type EventSchedule,
} from "@/shared/event-schedule";
import { googleCalendarUrl } from "@/shared/event-calendar-links";
import { buildEventIcs, eventCalendarDetails } from "@/shared/event-ics";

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

const DAY_MS = 86_400_000;
const MIDNIGHT_2027_03_20 = Date.UTC(2027, 2, 20);
const NZ_MIDNIGHT_2027_03_20 = Date.UTC(2027, 2, 19, 11);
const NOON_UTC_2027_03_20 = Date.UTC(2027, 2, 20, 12);

function shown(schedule: EventSchedule, timeZone: string) {
  const details = eventCalendarDetails({
    event: { ...schedule, name: "Hui" },
    timeZone,
    description: undefined,
  });

  return {
    page: when(schedule),
    ics:
      details === null
        ? null
        : buildEventIcs({ ...details, uid: "hui" })
            .split("\r\n")
            .filter((line) => line.startsWith("DTSTART") || line.startsWith("DTEND")),
    google: details === null ? null : new URL(googleCalendarUrl(details)).searchParams.get("dates"),
  };
}

const LEGACY_SCHEDULES: ReadonlyArray<{
  name: string;
  schedule: (legacyDay: number) => EventSchedule;
}> = [
  { name: "start only", schedule: (day) => ({ startDate: day }) },
  {
    name: "a start time rolling past midnight",
    schedule: (day) => ({ startDate: day, startTime: 1080 }),
  },
  {
    name: "endDate === startDate with no end time",
    schedule: (day) => ({ startDate: day, endDate: day, startTime: 1080 }),
  },
  {
    name: "multi-day with times",
    schedule: (day) => ({
      startDate: day,
      endDate: day + 2 * DAY_MS,
      startTime: 1080,
      endTime: 600,
    }),
  },
  {
    name: "an end time before the start time on the same day",
    schedule: (day) => ({ startDate: day, startTime: 600, endTime: 300 }),
  },
];

const LEGACY_DAYS = [
  { timeZone: "Pacific/Auckland", legacyDay: NZ_MIDNIGHT_2027_03_20 },
  { timeZone: "UTC", legacyDay: NOON_UTC_2027_03_20 },
];

for (const { timeZone, legacyDay } of LEGACY_DAYS) {
  for (const { name, schedule } of LEGACY_SCHEDULES) {
    test(`a legacy ${timeZone} Event with ${name} shows the same page dates, ICS and Google link after the move to UTC midnight`, () => {
      const legacy = schedule(legacyDay);
      const normalized = midnightEventSchedule(legacy);

      expect(needsMidnightEventSchedule(legacy)).toBe(true);
      expect(shown(normalized, timeZone)).toEqual(shown(legacy, timeZone));
      expect((normalized.startDate ?? 0) % DAY_MS).toBe(0);
      expect((normalized.endDate ?? 0) % DAY_MS).toBe(0);
      expect(normalized.endDate ?? Infinity).toBeGreaterThanOrEqual(normalized.startDate ?? 0);
      expect(needsMidnightEventSchedule(normalized)).toBe(false);
    });
  }
}

test("a legacy NZ Event stored at NZ midnight with 18:00 keeps the 05:00 next morning its page shows", () => {
  const legacy = { startDate: NZ_MIDNIGHT_2027_03_20, startTime: 1080 };
  const normalized = midnightEventSchedule(legacy);

  expect(normalized).toEqual({
    startDate: MIDNIGHT_2027_03_20,
    endDate: undefined,
    startTime: 300,
    endTime: undefined,
  });
  expect(shown(legacy, "Pacific/Auckland")).toEqual({
    page: "Saturday, 20 March 2027 at 5:00 am",
    ics: ["DTSTART:20270319T160000Z"],
    google: "20270319T160000Z/20270319T160000Z",
  });
  expect(shown(normalized, "Pacific/Auckland")).toEqual(shown(legacy, "Pacific/Auckland"));
});

test("a legacy Event whose end time lands the day before its rolled start drops the end time and shows the same page dates", () => {
  const legacy = { startDate: NOON_UTC_2027_03_20, startTime: 1080, endTime: 600 };
  const normalized = midnightEventSchedule(legacy);

  expect(normalized).toEqual({
    startDate: Date.UTC(2027, 2, 21),
    endDate: undefined,
    startTime: 360,
    endTime: undefined,
  });
  expect(when(normalized)).toBe(when(legacy));
});

test("an Event day already at UTC midnight is left as stored", () => {
  const schedules: EventSchedule[] = [
    {},
    { startDate: MIDNIGHT_2027_03_20 },
    { startDate: MIDNIGHT_2027_03_20, endDate: MIDNIGHT_2027_03_20, startTime: 1080 },
    { startDate: MIDNIGHT_2027_03_20, startTime: 1080, endTime: 1439 },
    { startDate: MIDNIGHT_2027_03_20, startTime: 600, endTime: 300 },
    {
      startDate: MIDNIGHT_2027_03_20,
      endDate: MIDNIGHT_2027_03_20 + DAY_MS,
      startTime: 1080,
      endTime: 60,
    },
  ];

  for (const schedule of schedules) {
    expect(midnightEventSchedule(schedule)).toEqual(eventSchedule(schedule));
    expect(needsMidnightEventSchedule(schedule)).toBe(false);
  }
});
