import { z } from "zod";
import type { Doc } from "@/convex/_generated/dataModel";
import { APP_LOCALE } from "@/shared/locale";

export const MINUTE_MS = 60_000;

export const MINUTES_PER_DAY = 24 * 60;

export type EventSchedule = Pick<Doc<"events">, "startDate" | "endDate" | "startTime" | "endTime">;

export type EventScheduleField = keyof EventSchedule;

export type EventScheduleEdit = { [Field in EventScheduleField]?: number | null };

type LooseEventSchedule = { [Field in EventScheduleField]?: number | null };

const TIME_OF_DAY_MESSAGE = "Enter a time between 00:00 and 23:59";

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
  startDate: "The Event must end after it starts",
  endDate: "The Event must end after it starts",
  startTime: "Start time must be before the end time",
  endTime: "End time must be after the start time. Set an end date if the Event runs past midnight",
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

export function formatEventSchedule(schedule: LooseEventSchedule): string | null {
  const { startTime, endTime } = schedule;
  const start = schedule.startDate || undefined;
  const end = schedule.endDate || undefined;

  if (start === undefined) return end === undefined ? null : dateFormat.format(new Date(end));

  const lastDay = end === undefined || end < start ? start : end;
  const multiDay = lastDay !== start;

  if (startTime == null) {
    return multiDay
      ? dateFormat.formatRange(new Date(start), new Date(lastDay))
      : dateFormat.format(new Date(start));
  }

  const startsAt = wallClock(start, startTime);

  if (endTime != null && (multiDay || endTime > startTime)) {
    return dateTimeFormat.formatRange(startsAt, wallClock(lastDay, endTime));
  }

  const startText = dateTimeFormat.format(startsAt);

  return multiDay ? `${startText} – ${dateFormat.format(new Date(lastDay))}` : startText;
}
