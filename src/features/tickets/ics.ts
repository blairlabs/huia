import { downloadBlob } from "@/lib/download";
import { MINUTE_MS, type EventSchedule } from "@/shared/event-schedule";
import { zonedWallClockToInstant } from "@/shared/time-zone";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function icsDate(ts: number): string {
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

function icsUtcStamp(ts: number = Date.now()): string {
  const d = new Date(ts);

  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

export type EventIcsInput = {
  uid: string;
  title: string;
  schedule: EventSchedule & { startDate: number };
  timeZone: string;
  location?: string;
  description?: string;
};

function icsInstant(day: number, minutes: number, timeZone: string): string {
  return icsUtcStamp(zonedWallClockToInstant(day + minutes * MINUTE_MS, timeZone));
}

function icsWhen({ schedule, timeZone }: EventIcsInput): string[] {
  const { startDate, endDate, startTime, endTime } = schedule;
  const lastDay = endDate ?? startDate;

  if (startTime === undefined) {
    return [
      `DTSTART;VALUE=DATE:${icsDate(startDate)}`,
      `DTEND;VALUE=DATE:${icsDate(addUtcDays(lastDay, 1))}`,
    ];
  }

  const start = `DTSTART:${icsInstant(startDate, startTime, timeZone)}`;

  if (endTime !== undefined) return [start, `DTEND:${icsInstant(lastDay, endTime, timeZone)}`];

  if (lastDay === startDate) return [start];

  return [start, `DTEND:${icsInstant(addUtcDays(lastDay, 1), 0, timeZone)}`];
}

export function buildEventIcs(input: EventIcsInput): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lectern//EN",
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

export function downloadIcs(ics: string, filename: string) {
  downloadBlob(new Blob([ics], { type: "text/calendar;charset=utf-8" }), filename);
}

export function icsFilename(eventName: string): string {
  const slug =
    eventName
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "") || "event";

  return `${slug}.ics`;
}
