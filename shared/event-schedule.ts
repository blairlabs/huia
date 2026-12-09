import { z } from "zod";
import type { Doc } from "@/convex/_generated/dataModel";
import { APP_LOCALE } from "@/shared/locale";

export const MINUTE_MS = 60_000;

export const MINUTES_PER_DAY = 24 * 60;

export type EventSchedule = Pick<Doc<"events">, "startDate" | "endDate" | "startTime" | "endTime">;

export type EventScheduleField = keyof EventSchedule;

export const EVENT_SCHEDULE_FIELDS: ReadonlyArray<EventScheduleField> = [
  "startDate",
  "endDate",
  "startTime",
  "endTime",
];

export type EventScheduleEdit = { [Field in EventScheduleField]?: number | null };

export const TIME_OF_DAY_MESSAGE = "Enter a time between 00:00 and 23:59";

export const eventTimeOfDaySchema = z
  .int(TIME_OF_DAY_MESSAGE)
  .min(0, TIME_OF_DAY_MESSAGE)
  .max(MINUTES_PER_DAY - 1, TIME_OF_DAY_MESSAGE);

export function eventSchedule(event: EventSchedule): EventSchedule {
  return {
    startDate: event.startDate,
    endDate: event.endDate,
    startTime: event.startTime,
    endTime: event.endTime,
  };
}

export function padTwoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

export function eventDateToInput(ts?: number): string {
  if (ts === undefined) return "";
  const d = new Date(ts);
  const year = String(d.getUTCFullYear()).padStart(4, "0");

  return `${year}-${padTwoDigits(d.getUTCMonth() + 1)}-${padTwoDigits(d.getUTCDate())}`;
}

export function eventDateFromInput(value: string): number | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return undefined;
  const [, year, month, day] = match;
  const ts = new Date(0).setUTCFullYear(Number(year), Number(month) - 1, Number(day));

  return Number.isNaN(ts) ? undefined : ts;
}

export function eventTimeToInput(minutes?: number): string {
  return minutes === undefined
    ? ""
    : `${padTwoDigits(Math.floor(minutes / 60))}:${padTwoDigits(minutes % 60)}`;
}

export function eventTimeFromInput(value: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value);

  if (!match) return undefined;
  const minutes = Number(match[1]) * 60 + Number(match[2]);

  return Number(match[2]) < 60 && minutes < MINUTES_PER_DAY ? minutes : undefined;
}

export function eventScheduleIsoStrings(schedule: EventSchedule) {
  return {
    startDate: schedule.startDate === undefined ? null : eventDateToInput(schedule.startDate),
    endDate: schedule.endDate === undefined ? null : eventDateToInput(schedule.endDate),
    startTime: schedule.startTime === undefined ? null : eventTimeToInput(schedule.startTime),
    endTime: schedule.endTime === undefined ? null : eventTimeToInput(schedule.endTime),
  };
}

export const EVENT_DAY_MS = MINUTES_PER_DAY * MINUTE_MS;

function timeOfDayMs(at: number): number {
  return ((at % EVENT_DAY_MS) + EVENT_DAY_MS) % EVENT_DAY_MS;
}

function minutesOfDay(at: number): number {
  return Math.floor(timeOfDayMs(at) / MINUTE_MS);
}

function dayOf(at: number): number {
  return at - timeOfDayMs(at);
}

export function midnightEventSchedule(schedule: EventSchedule): EventSchedule {
  const { startDate, endDate, startTime, endTime } = schedule;

  if (startDate === undefined) {
    return {
      ...eventSchedule(schedule),
      endDate: endDate === undefined ? undefined : dayOf(endDate),
    };
  }

  const lastDay = endDate === undefined || endDate < startDate ? startDate : endDate;
  const startsAt = startDate + (startTime ?? 0) * MINUTE_MS;
  const endsAt = lastDay + (endTime ?? 0) * MINUTE_MS;
  const startDay = dayOf(startsAt);
  const endDay = dayOf(endsAt);
  const endsBeforeStartDay = endDay < startDay;
  const keepsEndDate = endDate !== undefined || (endTime !== undefined && endDay > startDay);

  return {
    startDate: startDay,
    endDate: keepsEndDate ? Math.max(startDay, endDay) : undefined,
    startTime: startTime === undefined ? undefined : minutesOfDay(startsAt),
    endTime: endTime === undefined || endsBeforeStartDay ? undefined : minutesOfDay(endsAt),
  };
}

export function needsMidnightEventSchedule(schedule: EventSchedule): boolean {
  const normalized = midnightEventSchedule(schedule);

  return EVENT_SCHEDULE_FIELDS.some((field) => normalized[field] !== schedule[field]);
}

export function nextEventSchedule(current: EventSchedule, edit: EventScheduleEdit): EventSchedule {
  const pick = (field: EventScheduleField) =>
    edit[field] === undefined ? current[field] : (edit[field] ?? undefined);

  const clearsStartDate = edit.startDate === null;
  const clearsStartTime = clearsStartDate || edit.startTime === null;

  return {
    startDate: pick("startDate"),
    endDate: pick("endDate"),
    startTime: clearsStartDate ? undefined : pick("startTime"),
    endTime: clearsStartTime ? undefined : pick("endTime"),
  };
}

const DATE_ORDER_MESSAGES: Record<EventScheduleField, string> = {
  startDate: "Start date can't be after the end date",
  endDate: "End date can't be before the start date",
  startTime: "Start date can't be after the end date",
  endTime: "End date can't be before the start date",
};

const TIME_ORDER_MESSAGES: Record<EventScheduleField, string> = {
  startDate: "The event must end after it starts",
  endDate: "The event must end after it starts",
  startTime: "Start time must be before the end time",
  endTime: "End time must be after the start time. Set an end date if the event runs past midnight",
};

export function eventScheduleError(schedule: EventSchedule, edited: EventScheduleField) {
  const { startDate, endDate, startTime, endTime } = schedule;

  if (startTime !== undefined && startDate === undefined) {
    return { path: edited, message: "Set a start date before a start time" };
  }

  if (endTime !== undefined && startTime === undefined) {
    return { path: edited, message: "Set a start time before an end time" };
  }

  if (startDate !== undefined && endDate !== undefined && endDate < startDate) {
    return { path: edited, message: DATE_ORDER_MESSAGES[edited] };
  }

  const endsSameDay = endDate === undefined || endDate === startDate;

  if (startTime !== undefined && endTime !== undefined && endsSameDay && endTime <= startTime) {
    return { path: edited, message: TIME_ORDER_MESSAGES[edited] };
  }

  return undefined;
}

export function eventLastDaySort(schedule: EventSchedule): number {
  return schedule.endDate ?? schedule.startDate ?? Number.MAX_SAFE_INTEGER;
}

const dateFormat = new Intl.DateTimeFormat(APP_LOCALE, { dateStyle: "full", timeZone: "UTC" });

const dateTimeFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  dateStyle: "full",
  timeStyle: "short",
  timeZone: "UTC",
});

function wallClock(day: number, minutes: number | null | undefined): Date {
  return new Date(day + (minutes ?? 0) * MINUTE_MS);
}

function hidesCurrentYear(part: Intl.DateTimeFormatPart, currentYear: number | undefined): boolean {
  return part.type === "year" && Number(part.value) === currentYear;
}

function stableLiteral(value: string): string {
  return value.replaceAll(/\s+/gu, " ");
}

function dateText(
  parts: ReadonlyArray<Intl.DateTimeFormatPart>,
  currentYear: number | undefined,
): string {
  let text = "";

  for (const [index, part] of parts.entries()) {
    const next = parts[index + 1];
    const value = part.type === "literal" ? stableLiteral(part.value) : part.value;

    const hidesYear =
      hidesCurrentYear(part, currentYear) ||
      (part.type === "literal" &&
        value.trim() === "" &&
        next !== undefined &&
        hidesCurrentYear(next, currentYear));

    if (!hidesYear) text += value;
  }

  return text;
}

function formatDay(formatter: Intl.DateTimeFormat, date: Date, currentYear: number | undefined) {
  return dateText(formatter.formatToParts(date), currentYear);
}

function formatDayRange(
  formatter: Intl.DateTimeFormat,
  start: Date,
  end: Date,
  currentYear: number | undefined,
) {
  return dateText(formatter.formatRangeToParts(start, end), currentYear);
}

export function formatEventSchedule(
  schedule: EventScheduleEdit,
  currentYear?: number,
): string | null {
  const { startTime, endTime } = schedule;
  const start = schedule.startDate || undefined;
  const end = schedule.endDate || undefined;

  if (start === undefined) {
    return end === undefined ? null : formatDay(dateFormat, new Date(end), currentYear);
  }

  const lastDay = end === undefined || end < start ? start : end;
  const multiDay = lastDay !== start;

  if (startTime == null) {
    return multiDay
      ? formatDayRange(dateFormat, new Date(start), new Date(lastDay), currentYear)
      : formatDay(dateFormat, new Date(start), currentYear);
  }

  const startsAt = wallClock(start, startTime);

  if (endTime != null && (multiDay || endTime > startTime)) {
    return formatDayRange(dateTimeFormat, startsAt, wallClock(lastDay, endTime), currentYear);
  }

  const startText = formatDay(dateTimeFormat, startsAt, currentYear);

  return multiDay
    ? `${startText} – ${formatDay(dateFormat, new Date(lastDay), currentYear)}`
    : startText;
}
