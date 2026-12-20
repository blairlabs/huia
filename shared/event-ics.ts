import { eventSchedule, MINUTE_MS } from "@/shared/event-schedule";
import type { EventSchedule } from "@/shared/event-schedule";
import { zonedWallClockToInstant } from "@/shared/time-zone";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Formats the UTC calendar day from epoch milliseconds, without zero-padding the year. */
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
    .replaceAll("\\", String.raw`\\`)
    .replaceAll(";", String.raw`\;`)
    .replaceAll(",", String.raw`\,`)
    .replaceAll(/\r?\n/g, String.raw`\n`);
}

/** Formats epoch milliseconds as a UTC iCalendar timestamp, leaving the year unpadded. */
export function icsUtcStamp(ts: number): string {
  const d = new Date(ts);

  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Media type for UTF-8 calendar downloads and email attachments. */
export const ICS_CONTENT_TYPE = "text/calendar; charset=utf-8";

/** Calendar details with UTC-midnight day encodings and wall-clock minutes in the Organisation's time zone. */
export type EventCalendarDetails = {
  title: string;
  schedule: EventSchedule & { startDate: number };
  timeZone: string;
  location?: string;
  description?: string;
};

/** Calendar details with a caller-supplied UID to reuse across exports of the same entry, and the epoch milliseconds to stamp as `DTSTAMP` (stable across retries of one email send). */
export type EventIcsInput = EventCalendarDetails & { uid: string; stampedAt: number };

/** All-day boundaries use UTC-midnight milliseconds with an exclusive end; timed boundaries use epoch milliseconds. */
export type EventCalendarSpan =
  | { allDay: true; startDay: number; endDayExclusive: number }
  | { allDay: false; start: number; end: number | undefined };

function zonedInstant(day: number, minutes: number, timeZone: string): number {
  return zonedWallClockToInstant(day + minutes * MINUTE_MS, timeZone);
}

/** Converts the Event schedule to calendar boundaries; a timed Event with no end time ends at midnight after its last day if it spans multiple days, or has no end otherwise. */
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

/** Serialises one Event as a CRLF-delimited calendar file, omitting the end for a timed Event with no resolved end. */
export function buildEventIcs(input: EventIcsInput): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Huia//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}`,
    `DTSTAMP:${icsUtcStamp(input.stampedAt)}`,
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

/** Names a calendar download from the Event name, falling back to `event.ics` when no ASCII letters or digits remain. */
export function icsFilename(eventName: string): string {
  const slug =
    eventName
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "") || "event";

  return `${slug}.ics`;
}

/** Event data for calendar preparation, including Events that do not yet have a start date. */
export type CalendarEvent = EventSchedule & { name: string; location?: string };

/** Prepares details for a calendar link or file, returning null until the Event has a start date. */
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

/** Identifies the Ticket's calendar entry across downloads and attachments; the UID contains the private access token. */
export function ticketCalendarUid(accessToken: string): string {
  return `ticket-${accessToken}@huia.app`;
}

/** Identifies the public calendar entry by Event ID so the UID survives slug changes. */
export function eventCalendarUid(eventId: string): string {
  return `event-${eventId}@huia.app`;
}
