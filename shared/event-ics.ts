import { eventSchedule, MINUTE_MS, type EventSchedule } from "@/shared/event-schedule";
import { zonedWallClockToInstant } from "@/shared/time-zone";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function icsDate(ts: number): string {
  const d = new Date(ts);

  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

function addUtcDays(ts: number, days: number): number {
  const d = new Date(ts);
  d.setUTCDate(d.getUTCDate() + days);

  return d.getTime();
}

function escapeIcsText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll(/\r?\n/g, "\\n");
}

export function icsUtcStamp(ts: number = Date.now()): string {
  const d = new Date(ts);

  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

export const ICS_CONTENT_TYPE = "text/calendar; charset=utf-8";

export type EventCalendarDetails = {
  title: string;
  schedule: EventSchedule & { startDate: number };
  timeZone: string;
  location?: string;
  description?: string;
};

export type EventIcsInput = EventCalendarDetails & { uid: string };

export type EventCalendarSpan =
  | { allDay: true; startDay: number; endDayExclusive: number }
  | { allDay: false; start: number; end: number | undefined };

function zonedInstant(day: number, minutes: number, timeZone: string): number {
  return zonedWallClockToInstant(day + minutes * MINUTE_MS, timeZone);
}

export function eventCalendarSpan({ schedule, timeZone }: EventCalendarDetails): EventCalendarSpan {
  const { startDate, endDate, startTime, endTime } = schedule;
  const lastDay = endDate ?? startDate;

  if (startTime === undefined) {
    return { allDay: true, startDay: startDate, endDayExclusive: addUtcDays(lastDay, 1) };
  }

  const start = zonedInstant(startDate, startTime, timeZone);

  if (endTime !== undefined) {
    return { allDay: false, start, end: zonedInstant(lastDay, endTime, timeZone) };
  }

  if (lastDay === startDate) return { allDay: false, start, end: undefined };

  return { allDay: false, start, end: zonedInstant(addUtcDays(lastDay, 1), 0, timeZone) };
}

function icsWhen(input: EventIcsInput): string[] {
  const span = eventCalendarSpan(input);

  if (span.allDay) {
    return [
      `DTSTART;VALUE=DATE:${icsDate(span.startDay)}`,
      `DTEND;VALUE=DATE:${icsDate(span.endDayExclusive)}`,
    ];
  }

  const start = `DTSTART:${icsUtcStamp(span.start)}`;

  return span.end === undefined ? [start] : [start, `DTEND:${icsUtcStamp(span.end)}`];
}

export function buildEventIcs(input: EventIcsInput): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Huia//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}`,
    `DTSTAMP:${icsUtcStamp()}`,
    ...icsWhen(input),
    `SUMMARY:${escapeIcsText(input.title)}`,
  ];

  if (input.location) {
    lines.push(`LOCATION:${escapeIcsText(input.location)}`);
  }

  if (input.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(input.description)}`);
  }

  lines.push("END:VEVENT", "END:VCALENDAR", "");

  return lines.join("\r\n");
}

export function icsFilename(eventName: string): string {
  const slug =
    eventName
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "") || "event";

  return `${slug}.ics`;
}

export type CalendarEvent = EventSchedule & { name: string; location?: string };

export function eventCalendarDetails({
  event,
  timeZone,
  description,
}: {
  event: CalendarEvent;
  timeZone: string;
  description: string | undefined;
}): EventCalendarDetails | null {
  const { startDate } = event;

  if (startDate === undefined) return null;

  return {
    title: event.name,
    schedule: { ...eventSchedule(event), startDate },
    timeZone,
    location: event.location,
    description,
  };
}

export function ticketCalendarUid(accessToken: string): string {
  return `ticket-${accessToken}@huia.app`;
}

export function eventCalendarUid(eventId: string): string {
  return `event-${eventId}@huia.app`;
}
