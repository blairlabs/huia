import { APP_LOCALE } from "@/shared/locale";
import { formatEventSchedule, MINUTES_PER_DAY, type EventSchedule } from "@/shared/event-schedule";
import { todayInTimeZone } from "@/shared/time-zone";

const eventDateTexts = new Map<string, string>();

const EVENT_DATE_TEXTS_LIMIT = 512;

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

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatDateTimeInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function dateTimeInputToTimestamp(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const ts = Date.parse(value);

  return Number.isNaN(ts) ? undefined : ts;
}

export function eventDateToInput(ts?: number): string {
  if (!ts) return "";
  const d = new Date(ts);

  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function eventDateFromInput(value: string): number | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return undefined;
  const [, year, month, day] = match;
  const ts = Date.UTC(Number(year), Number(month) - 1, Number(day));

  return Number.isNaN(ts) ? undefined : ts;
}

export function eventTimeToInput(minutes?: number): string {
  return minutes === undefined ? "" : `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function eventTimeFromInput(value: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value);

  if (!match) return undefined;
  const minutes = Number(match[1]) * 60 + Number(match[2]);

  return Number(match[2]) < 60 && minutes < MINUTES_PER_DAY ? minutes : undefined;
}

export function isValidEventDateInput(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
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

export function formatDateTimeMinute(ts: number, timeZone: string): string {
  const parts = new Map(
    minuteFormat(timeZone)
      .formatToParts(ts)
      .map((part) => [part.type, part.value]),
  );

  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")} ${parts.get("hour")}:${parts.get("minute")}`;
}

export function supportedTimeZones(): string[] {
  return Intl.supportedValuesOf("timeZone");
}

const monthShortFormat = new Intl.DateTimeFormat(APP_LOCALE, { month: "short" });

export function formatMonthShort(date: Date): string {
  return monthShortFormat.format(date);
}

const calendarDayFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function formatCalendarDay(day: number): string {
  return calendarDayFormat.format(day);
}

const pickerDateFormat = new Intl.DateTimeFormat(APP_LOCALE, { dateStyle: "medium" });

export function formatPickerDate(date: Date): string {
  return pickerDateFormat.format(date);
}

export function dateInputToLocalDate(value: string): Date | undefined {
  if (!isValidEventDateInput(value)) return undefined;
  const [year, month, day] = value.split("-").map(Number);

  return new Date(year, month - 1, day);
}

export function localDateToDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const graphemeSegmenter = new Intl.Segmenter(APP_LOCALE, { granularity: "grapheme" });

export function splitGraphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

const browserDateFormat = new Intl.DateTimeFormat(APP_LOCALE);

export function browserTimeZone(): string {
  return browserDateFormat.resolvedOptions().timeZone;
}
