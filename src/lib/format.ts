const eventDateFormat = new Intl.DateTimeFormat("en-NZ", { dateStyle: "full" });

function formatEventDate(ts?: number): string {
  return ts ? eventDateFormat.format(new Date(ts)) : "";
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatEventDates(start?: number, end?: number): string {
  if (!start && !end) return "Date to be announced";

  if (start && end) {
    const startDate = new Date(start);
    const endDate = new Date(end);
    if (isSameCalendarDay(startDate, endDate)) return formatEventDate(start);

    if ("formatRange" in eventDateFormat && typeof eventDateFormat.formatRange === "function") {
      return eventDateFormat.formatRange(startDate, endDate);
    }

    return `${formatEventDate(start)} – ${formatEventDate(end)}`;
  }

  return formatEventDate(start ?? end);
}

export function eventDateToInput(ts?: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function eventDateFromInput(value: string): number | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day] = match;
  const ts = new Date(Number(year), Number(month) - 1, Number(day)).getTime();
  return Number.isNaN(ts) ? undefined : ts;
}

const nzdFormat = new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD" });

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
