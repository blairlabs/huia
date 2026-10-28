/**
 * The Organisation's time zone. It decides when "today" starts for the public
 * Events list and how timestamps are shown. Event dates themselves are
 * timezone-free calendar days stored at UTC midnight.
 *
 * This module is imported by src/, so it must stay server-free.
 */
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

/**
 * True when `timeZone` is an IANA identifier the runtime understands.
 * `Intl.DateTimeFormat` accepts aliases such as "UTC" and rejects invented IDs.
 */
export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;

  try {
    formatterFor(timeZone);

    return true;
  } catch {
    return false;
  }
}

/** The canonical IANA identifier for `timeZone`, or undefined when it is not valid. */
export function canonicalTimeZone(timeZone: string): string | undefined {
  if (!isValidTimeZone(timeZone)) return undefined;

  return formatterFor(timeZone).resolvedOptions().timeZone;
}

/**
 * The current calendar date in `timeZone`, as UTC midnight of that day, the
 * form Event dates are stored in. An unknown zone falls back to the default so
 * a bad stored value cannot break the public page.
 */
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
