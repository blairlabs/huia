import { APP_LOCALE } from "@/shared/locale";
import {
  eventDateFromInput,
  eventDateToInput,
  formatEventSchedule,
  formatTimeOfDay,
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

/** Fixed because ICU builds disagree on `Sept` and `Sep`, which makes server and browser text differ. */
const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sept",
  "Oct",
  "Nov",
  "Dec",
];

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

function minuteParts(ts: number, timeZone: string) {
  return new Map(
    minuteFormat(timeZone)
      .formatToParts(ts)
      .map((part) => [part.type, part.value]),
  );
}

/** Formats epoch milliseconds as `YYYY-MM-DD HH:mm` (24-hour) in the given IANA `timeZone`. */
export function formatDateTimeMinute(ts: number, timeZone: string): string {
  const parts = minuteParts(ts, timeZone);

  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")} ${parts.get("hour")}:${parts.get("minute")}`;
}

/** Formats epoch milliseconds as text such as `1 Sept 2026, 1:05 pm` in the given IANA `timeZone`. */
export function formatDateTime(ts: number, timeZone: string): string {
  const parts = minuteParts(ts, timeZone);
  const month = SHORT_MONTH_NAMES[Number(parts.get("month")) - 1];
  const time = formatTimeOfDay(Number(parts.get("hour")) * 60 + Number(parts.get("minute")));

  return `${Number(parts.get("day"))} ${month} ${parts.get("year")}, ${time}`;
}

/** Returns the canonical IANA time zone identifiers listed by the current runtime; accepted aliases such as `UTC` may be absent. */
export function supportedTimeZones(): string[] {
  return Intl.supportedValuesOf("timeZone");
}

/** Formats the abbreviated month name of `date` in local time. */
export function formatMonthShort(date: Date): string {
  return `${SHORT_MONTH_NAMES[date.getMonth()]}`;
}

/** Formats a UTC-midnight timestamp as a numeric day and abbreviated month without time-zone shifting. */
export function formatCalendarDay(day: number): string {
  const date = new Date(day);

  return `${date.getUTCDate()} ${SHORT_MONTH_NAMES[date.getUTCMonth()]}`;
}

/** Formats a `Date` in local time as text such as `1 Sept 2026` for date-picker display. */
export function formatPickerDate(date: Date): string {
  return `${date.getDate()} ${formatMonthShort(date)} ${date.getFullYear()}`;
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
