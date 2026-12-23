import { z } from "zod";
import type { Doc } from "@/convex/_generated/dataModel";

/** Milliseconds per minute for converting wall-clock offsets. */
export const MINUTE_MS = 60_000;

/** Exclusive upper bound for minutes since local midnight. */
export const MINUTES_PER_DAY = 24 * 60;

/** Event dates are local calendar days encoded as UTC-midnight milliseconds, and times are minutes since local midnight. */
export type EventSchedule = Pick<Doc<"events">, "startDate" | "endDate" | "startTime" | "endTime">;

/** Schedule field names used to attach validation errors to an edit. */
export type EventScheduleField = keyof EventSchedule;

/** Sets error attribution for multi-field edits: the last supplied field in this list receives the cross-field error. */
export const EVENT_SCHEDULE_FIELDS: ReadonlyArray<EventScheduleField> = [
  "startDate",
  "endDate",
  "startTime",
  "endTime",
];

/** Partial schedule update where `null` clears a value and omission preserves it unless a related field is cleared. */
export type EventScheduleEdit = { [Field in EventScheduleField]?: number | null };

/** Validation message shared by the integer and range checks for a wall-clock time. */
export const TIME_OF_DAY_MESSAGE = "Enter a time between 00:00 and 23:59";

/** Accepts whole minutes since local midnight within a single wall-clock day. */
export const eventTimeOfDaySchema = z
  .int(TIME_OF_DAY_MESSAGE)
  .min(0, TIME_OF_DAY_MESSAGE)
  .max(MINUTES_PER_DAY - 1, TIME_OF_DAY_MESSAGE);

/** Copies just the schedule fields from an Event without filling in missing values. */
export function eventSchedule(event: EventSchedule): EventSchedule {
  return {
    startDate: event.startDate,
    endDate: event.endDate,
    startTime: event.startTime,
    endTime: event.endTime,
  };
}

/** Left-pads a numeric component with zeroes to at least two characters without truncating it. */
export function padTwoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** Formats a UTC-encoded calendar day as `YYYY-MM-DD`, or an empty string when unset. */
export function eventDateToInput(ts?: number): string {
  if (ts === undefined) return "";
  const d = new Date(ts);
  const year = String(d.getUTCFullYear()).padStart(4, "0");

  return `${year}-${padTwoDigits(d.getUTCMonth() + 1)}-${padTwoDigits(d.getUTCDate())}`;
}

/** Parses `YYYY-MM-DD` into UTC-midnight milliseconds, returning `undefined` for empty or nonmatching input and normalising out-of-range components. */
export function eventDateFromInput(value: string): number | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return undefined;
  const [, year, month, day] = match;
  const ts = new Date(0).setUTCFullYear(Number(year), Number(month) - 1, Number(day));

  return Number.isNaN(ts) ? undefined : ts;
}

/** Formats minutes since local midnight as 24-hour `HH:mm`, or an empty string when unset. */
export function eventTimeToInput(minutes?: number): string {
  return minutes === undefined
    ? ""
    : `${padTwoDigits(Math.floor(minutes / 60))}:${padTwoDigits(minutes % 60)}`;
}

/** Parses 24-hour `HH:mm` into minutes since local midnight, returning `undefined` for invalid or empty input. */
export function eventTimeFromInput(value: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value);

  if (!match) return undefined;
  const minutes = Number(match[1]) * 60 + Number(match[2]);

  return Number(match[2]) < 60 && minutes < MINUTES_PER_DAY ? minutes : undefined;
}

/** Serialises local dates and times separately as `YYYY-MM-DD` and `HH:mm`, using `null` for unset fields. */
export function eventScheduleIsoStrings(schedule: EventSchedule) {
  return {
    startDate: schedule.startDate === undefined ? null : eventDateToInput(schedule.startDate),
    endDate: schedule.endDate === undefined ? null : eventDateToInput(schedule.endDate),
    startTime: schedule.startTime === undefined ? null : eventTimeToInput(schedule.startTime),
    endTime: schedule.endTime === undefined ? null : eventTimeToInput(schedule.endTime),
  };
}

/** Fixed millisecond step between UTC-midnight encodings of adjacent Event dates. */
export const EVENT_DAY_MS = MINUTES_PER_DAY * MINUTE_MS;

/** Applies an edit, clearing both times if the start date is cleared and clearing the end time if the start time is cleared. */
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

/** Returns the first cross-field schedule error against the edited field, or `undefined` when the fields agree. */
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

/** Uses the inclusive end date, then the start date, as the sort key and places undated Events last in ascending order. */
export function eventLastDaySort(schedule: EventSchedule): number {
  return schedule.endDate ?? schedule.startDate ?? Number.MAX_SAFE_INTEGER;
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function clockText(minutes: number): string {
  return `${Math.floor(minutes / 60) % 12 || 12}:${padTwoDigits(minutes % 60)}`;
}

function dayPeriod(minutes: number): string {
  return minutes < MINUTES_PER_DAY / 2 ? "am" : "pm";
}

/**
 * Formats minutes since local midnight as 12-hour text such as `7:00 pm`. The wording is fixed
 * because ICU builds disagree on `pm` and `PM`, which makes server and browser text differ.
 */
export function formatTimeOfDay(minutes: number): string {
  return `${clockText(minutes)} ${dayPeriod(minutes)}`;
}

function weekdayAndDay(date: Date): string {
  return `${WEEKDAY_NAMES[date.getUTCDay()]}, ${date.getUTCDate()}`;
}

function monthAndYear(date: Date, currentYear: number | undefined): string {
  const month = MONTH_NAMES[date.getUTCMonth()];
  const year = date.getUTCFullYear();

  return year === currentYear ? `${month}` : `${month} ${year}`;
}

function formatDay(day: number, currentYear: number | undefined): string {
  const date = new Date(day);

  return `${weekdayAndDay(date)} ${monthAndYear(date, currentYear)}`;
}

function formatDayRange(start: number, end: number, currentYear: number | undefined): string {
  const from = new Date(start);
  const to = new Date(end);
  let startText = weekdayAndDay(from);

  if (from.getUTCFullYear() !== to.getUTCFullYear()) {
    startText = formatDay(start, currentYear);
  } else if (from.getUTCMonth() !== to.getUTCMonth()) {
    startText += ` ${MONTH_NAMES[from.getUTCMonth()]}`;
  }

  return `${startText} – ${formatDay(end, currentYear)}`;
}

function formatTimeRange(startTime: number, endTime: number): string {
  const startText =
    dayPeriod(startTime) === dayPeriod(endTime) ? clockText(startTime) : formatTimeOfDay(startTime);

  return `${startText} – ${formatTimeOfDay(endTime)}`;
}

/** Formats local dates and times without zone conversion, hides the supplied current year, and treats zero dates as unset. */
export function formatEventSchedule(
  schedule: EventScheduleEdit,
  currentYear?: number,
): string | null {
  const { startTime, endTime } = schedule;
  const start = schedule.startDate || undefined;
  const end = schedule.endDate || undefined;

  if (start === undefined) return end === undefined ? null : formatDay(end, currentYear);

  const lastDay = end === undefined || end < start ? start : end;
  const multiDay = lastDay !== start;

  if (startTime == null) {
    return multiDay ? formatDayRange(start, lastDay, currentYear) : formatDay(start, currentYear);
  }

  const startDay = formatDay(start, currentYear);

  if (!multiDay && endTime != null && endTime > startTime) {
    return `${startDay}, ${formatTimeRange(startTime, endTime)}`;
  }

  const startText = `${startDay} at ${formatTimeOfDay(startTime)}`;

  if (!multiDay) return startText;

  const lastText = formatDay(lastDay, currentYear);

  return `${startText} – ${endTime == null ? lastText : `${lastText} at ${formatTimeOfDay(endTime)}`}`;
}
