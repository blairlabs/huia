/** Event dates are calendar days stored as UTC midnight of that day. */
export const APP_LOCALE = "en-NZ";

const eventDateFormat = new Intl.DateTimeFormat(APP_LOCALE, {
  dateStyle: "full",
  timeZone: "UTC",
});

function formatEventDate(ts?: number): string {
  return ts ? eventDateFormat.format(new Date(ts)) : "";
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

export function formatEventDates(start?: number, end?: number): string {
  if (!start && !end) return "Date to be announced";

  if (start && end) {
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (isSameCalendarDay(startDate, endDate)) return formatEventDate(start);

    return eventDateFormat.formatRange(startDate, endDate);
  }

  return formatEventDate(start ?? end);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function eventDateToInput(ts?: number): string {
  if (!ts) return "";
  const d = new Date(ts);

  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function eventDateFromInput(value: string): number | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return undefined;
  const [, year, month, day] = match;
  const ts = Date.UTC(Number(year), Number(month) - 1, Number(day));

  return Number.isNaN(ts) ? undefined : ts;
}

/** True when `value` is a real calendar date in `YYYY-MM-DD` form. */
export function isValidEventDateInput(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

function dateTimeFormat(timeZone: string): Intl.DateTimeFormat {
  const cached = dateTimeFormats.get(timeZone);

  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat(APP_LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });

  dateTimeFormats.set(timeZone, formatter);

  return formatter;
}

/**
 * Human-readable date and time in the Organisation's time zone, e.g. for
 * scheduled/sent email timestamps. Event dates use `formatEventDates`, which
 * stays in UTC because they are calendar days.
 */
export function formatDateTime(ts: number, timeZone: string): string {
  return dateTimeFormat(timeZone).format(new Date(ts));
}

const nzdFormat = new Intl.NumberFormat(APP_LOCALE, { style: "currency", currency: "NZD" });

export function formatPrice(cents: number): string {
  return nzdFormat.format(cents / 100);
}

export function priceToInput(cents: number): string {
  if (cents <= 0) return "";

  return (cents / 100).toFixed(2);
}

export function priceFromInput(value: string): number {
  const parsed = Number.parseFloat(value);

  if (Number.isNaN(parsed) || parsed < 0) return 0;

  return Math.round(parsed * 100);
}

/** Every IANA time zone the runtime knows, for the Organisation settings picker. */
export function supportedTimeZones(): string[] {
  return Intl.supportedValuesOf("timeZone");
}

/** Strict decimal-dollar parser for ticket prices. Rejects scientific notation. */
export function parseTicketPriceCents(value: string): number | null {
  const trimmed = value.trim();

  if (!trimmed || !/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;

  const [whole, fraction = ""] = trimmed.split(".");
  const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));

  if (!Number.isSafeInteger(cents) || cents <= 0) return null;

  return cents;
}
