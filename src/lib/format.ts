import { APP_LOCALE } from "@/shared/locale";
import {
  eventDateFromInput,
  eventDateToInput,
  formatEventSchedule,
  padTwoDigits,
} from "@/shared/event-schedule";
import type { EventSchedule } from "@/shared/event-schedule";
import { todayInTimeZone } from "@/shared/time-zone";

const eventDateTexts = new Map<string, string>();

const EVENT_DATE_TEXTS_LIMIT = 512;

/** Formats an Event's local schedule using the current year in `timeZone` (cached up to 512 entries), falling back to `"Date to be announced"` when undated. */
export function formatEventDates(schedule: EventSchedule, timeZone: string): string {
  const currentYear = new Date(todayInTimeZone(timeZone)).getUTCFullYear();

  const key = [
    currentYear,
    timeZone,
    schedule.startDate,
    schedule.endDate,
    schedule.startTime,
    schedule.endTime,
  ].join("|");

  const cached = eventDateTexts.get(key);

  if (cached !== undefined) return cached;

  const text = formatEventSchedule(schedule, currentYear) ?? "Date to be announced";

  if (eventDateTexts.size >= EVENT_DATE_TEXTS_LIMIT) eventDateTexts.clear();

  eventDateTexts.set(key, text);

  return text;
}

/** Formats a `Date` in local wall-clock time as `YYYY-MM-DDTHH:mm` for `datetime-local` inputs. */
export function formatDateTimeInputValue(date: Date): string {
  return `${date.getFullYear()}-${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(date.getDate())}T${padTwoDigits(
    date.getHours(),
  )}:${padTwoDigits(date.getMinutes())}`;
}

/** Parses a date-time input string into epoch milliseconds, returning `undefined` for blank or unparseable input. */
export function dateTimeInputToTimestamp(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const ts = Date.parse(value);

  return Number.isNaN(ts) ? undefined : ts;
}

/** Returns `true` when `value` is a strict `YYYY-MM-DD` calendar date without out-of-range component normalisation. */
export function isValidEventDateInput(value: string): boolean {
  const day = eventDateFromInput(value);

  return day !== undefined && eventDateToInput(day) === value;
}

const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

function dateTimeFormat(timeZone: string): Intl.DateTimeFormat {
  const cached = dateTimeFormats.get(timeZone);

  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat(APP_LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });

  dateTimeFormats.set(timeZone, formatter);

  return formatter;
}

/** Formats epoch milliseconds as a medium date and short time in `APP_LOCALE` for the given IANA `timeZone`. */
export function formatDateTime(ts: number, timeZone: string): string {
  return dateTimeFormat(timeZone).format(new Date(ts));
}

const minuteFormats = new Map<string, Intl.DateTimeFormat>();

function minuteFormat(timeZone: string): Intl.DateTimeFormat {
  const cached = minuteFormats.get(timeZone);

  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });

  minuteFormats.set(timeZone, formatter);

  return formatter;
}

/** Formats epoch milliseconds as `YYYY-MM-DD HH:mm` (24-hour) in the given IANA `timeZone`. */
export function formatDateTimeMinute(ts: number, timeZone: string): string {
  const parts = new Map(
    minuteFormat(timeZone)
      .formatToParts(ts)
      .map((part) => [part.type, part.value]),
  );

  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")} ${parts.get("hour")}:${parts.get("minute")}`;
}

/** Returns the canonical IANA time zone identifiers listed by the current runtime; accepted aliases such as `UTC` may be absent. */
export function supportedTimeZones(): string[] {
  return Intl.supportedValuesOf("timeZone");
}

const monthShortFormat = new Intl.DateTimeFormat(APP_LOCALE, { month: "short" });

/** Formats the abbreviated month name of `date` in `APP_LOCALE`. */
export function formatMonthShort(date: Date): string {
  return monthShortFormat.format(date);
}

const calendarDayFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** Formats a UTC-midnight timestamp as a numeric day and abbreviated month in `APP_LOCALE` without time-zone shifting. */
export function formatCalendarDay(day: number): string {
  return calendarDayFormat.format(day);
}

const pickerDateFormat = new Intl.DateTimeFormat(APP_LOCALE, { dateStyle: "medium" });

/** Formats a `Date` using `APP_LOCALE` medium date style for date-picker display. */
export function formatPickerDate(date: Date): string {
  return pickerDateFormat.format(date);
}

/** Parses a valid `YYYY-MM-DD` string into a local-midnight `Date`, or `undefined` if invalid. */
export function dateInputToLocalDate(value: string): Date | undefined {
  const day = eventDateFromInput(value);

  if (day === undefined || eventDateToInput(day) !== value) return undefined;
  const date = new Date(day);

  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Formats a `Date` in local calendar components as `YYYY-MM-DD`. */
export function localDateToDateInput(date: Date): string {
  return `${date.getFullYear()}-${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(date.getDate())}`;
}

const graphemeSegmenter = new Intl.Segmenter(APP_LOCALE, { granularity: "grapheme" });

/** Splits `text` into user-perceived grapheme clusters using `APP_LOCALE`. */
export function splitGraphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

const browserDateFormat = new Intl.DateTimeFormat(APP_LOCALE);

/** Returns the IANA time zone identifier resolved from the browser's current environment. */
export function browserTimeZone(): string {
  return browserDateFormat.resolvedOptions().timeZone;
}
