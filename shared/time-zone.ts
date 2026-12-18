import { z } from "zod";

/** Fallback when the Organisation's time zone is unset or unrecognised. */
export const DEFAULT_TIME_ZONE = "Pacific/Auckland";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);

  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat("en-NZ", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  formatters.set(timeZone, formatter);

  return formatter;
}

/** Checks whether the runtime recognises a non-empty time zone identifier as supplied. */
export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;

  try {
    formatterFor(timeZone);

    return true;
  } catch {
    return false;
  }
}

/** Returns the runtime's resolved time zone identifier, or `undefined` if it is unrecognised. */
export function canonicalTimeZone(timeZone: string): string | undefined {
  if (!isValidTimeZone(timeZone)) return undefined;

  return formatterFor(timeZone).resolvedOptions().timeZone;
}

/** Encodes the zone's calendar day at `now` as UTC-midnight milliseconds, falling back to the default zone for invalid input. */
export function todayInTimeZone(timeZone: string, now: number = Date.now()): number {
  const formatter = formatterFor(isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE);
  let year = 0;
  let month = 0;
  let day = 0;

  for (const part of formatter.formatToParts(new Date(now))) {
    if (part.type === "year") year = Number(part.value);

    if (part.type === "month") month = Number(part.value);

    if (part.type === "day") day = Number(part.value);
  }

  return Date.UTC(year, month - 1, day);
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat>();

function offsetFormatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = offsetFormatters.get(timeZone);

  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat("en-NZ", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });

  offsetFormatters.set(timeZone, formatter);

  return formatter;
}

function zoneOffsetAt(timeZone: string, instant: number): number {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};

  for (const part of offsetFormatterFor(timeZone).formatToParts(new Date(instant))) {
    parts[part.type] = Number(part.value);
  }

  const wallClock = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0,
  );

  return wallClock - Math.floor(instant / 1000) * 1000;
}

/** Converts UTC-encoded wall time to epoch milliseconds using the default for invalid zones; DST gaps are not rejected. */
export function zonedWallClockToInstant(wallClock: number, timeZone: string): number {
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  const guess = wallClock - zoneOffsetAt(zone, wallClock);

  return wallClock - zoneOffsetAt(zone, guess);
}

/** Trims a time zone identifier and returns the runtime's resolved form, rejecting unrecognised values. */
export const timeZoneSchema = z
  .string()
  .trim()
  .transform((timeZone, ctx) => {
    const canonical = canonicalTimeZone(timeZone);

    if (canonical) return canonical;

    ctx.addIssue({ code: "custom", message: "Choose a valid IANA time zone" });

    return z.NEVER;
  });
