import { downloadBlob } from "@/lib/download";

/** Format a calendar-day timestamp as an all-day ICS date (`YYYYMMDD`) in UTC. */
function icsDate(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

function addUtcDays(ts: number, days: number): number {
  const d = new Date(ts);
  d.setUTCDate(d.getUTCDate() + days);
  return d.getTime();
}

/** Escape text for ICS SUMMARY / DESCRIPTION / LOCATION values. */
function escapeIcsText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll(/\r?\n/g, "\\n");
}

function icsUtcStamp(ts: number = Date.now()): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

export type AllDayEventIcsInput = {
  uid: string;
  title: string;
  startDate: number;
  /** Inclusive last day; omit for a single-day Event. */
  endDate?: number;
  location?: string;
  description?: string;
};

/**
 * Build a VCALENDAR with one all-day VEVENT.
 * `endDate` is inclusive; ICS DTEND is the next UTC calendar day (exclusive).
 * Event dates are UTC midnights of calendar days (see `eventDateFromInput`).
 */
export function buildAllDayEventIcs(input: AllDayEventIcsInput): string {
  const inclusiveEnd = input.endDate ?? input.startDate;
  const dtEnd = addUtcDays(inclusiveEnd, 1);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lectern//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}`,
    `DTSTAMP:${icsUtcStamp()}`,
    `DTSTART;VALUE=DATE:${icsDate(input.startDate)}`,
    `DTEND;VALUE=DATE:${icsDate(dtEnd)}`,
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
