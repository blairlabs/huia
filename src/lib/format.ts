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

export function formatDateTimeInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function dateTimeInputToTimestamp(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const ts = Date.parse(value);

  return Number.isNaN(ts) ? undefined : ts;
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

export function formatDateTime(ts: number, timeZone: string): string {
  return dateTimeFormat(timeZone).format(new Date(ts));
}

export const NZD_INPUT_FORMAT: Intl.NumberFormatOptions = { style: "currency", currency: "NZD" };

const nzdFormat = new Intl.NumberFormat(APP_LOCALE, NZD_INPUT_FORMAT);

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

export function supportedTimeZones(): string[] {
  return Intl.supportedValuesOf("timeZone");
}

export function parseTicketPriceCents(value: string): number | null {
  const trimmed = value.trim();

  if (!trimmed || !/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;

  const [whole, fraction = ""] = trimmed.split(".");
  const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));

  if (!Number.isSafeInteger(cents) || cents <= 0) return null;

  return cents;
}

const monthShortFormat = new Intl.DateTimeFormat(APP_LOCALE, { month: "short" });

export function formatMonthShort(date: Date): string {
  return monthShortFormat.format(date);
}

const pickerDateFormat = new Intl.DateTimeFormat(APP_LOCALE, { dateStyle: "medium" });

export function formatPickerDate(date: Date): string {
  return pickerDateFormat.format(date);
}

export function dateInputToLocalDate(value: string): Date | undefined {
  if (!isValidEventDateInput(value)) return undefined;
  const [year, month, day] = value.split("-").map(Number);

  return new Date(year, month - 1, day);
}

export function localDateToDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
