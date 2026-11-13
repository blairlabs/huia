import { z } from "zod";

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

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;

  try {
    formatterFor(timeZone);

    return true;
  } catch {
    return false;
  }
}

export function canonicalTimeZone(timeZone: string): string | undefined {
  if (!isValidTimeZone(timeZone)) return undefined;

  return formatterFor(timeZone).resolvedOptions().timeZone;
}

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

export const timeZoneSchema = z
  .string()
  .trim()
  .transform((timeZone, ctx) => {
    const canonical = canonicalTimeZone(timeZone);

    if (canonical) return canonical;

    ctx.addIssue({ code: "custom", message: "Choose a valid IANA time zone" });

    return z.NEVER;
  });
