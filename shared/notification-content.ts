import type { Infer } from "convex/values";
import type { notificationBrandValidator } from "@/convex/notifications/targets";
import { HEX_COLOR } from "@/shared/color";

const DEFAULT_ACCENT_COLOR = 0x5865f2;

const eventDateFormat = new Intl.DateTimeFormat("en-NZ", {
  dateStyle: "full",
  timeZone: "UTC",
});

export type NotificationBrand = Infer<typeof notificationBrandValidator>;

export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;

  return `${value.slice(0, maxLength - 1)}…`;
}

export function clean(value: string): string {
  let cleaned = "";

  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    cleaned += code < 32 || code === 127 ? " " : character;
  }

  return cleaned.trim();
}

export function safeText(value: string, maxLength: number): string {
  return truncate(clean(value), maxLength);
}

function isSameUtcCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

export function formatEventDates(start?: number | null, end?: number | null): string | null {
  if (start && end) {
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (isSameUtcCalendarDay(startDate, endDate)) return eventDateFormat.format(startDate);

    if (endDate < startDate) return eventDateFormat.format(startDate);

    return eventDateFormat.formatRange(startDate, endDate);
  }

  const only = start ?? end;

  return only ? eventDateFormat.format(new Date(only)) : null;
}

export function accentColorToInt(accent?: string | null): number {
  if (!accent || !HEX_COLOR.test(accent)) return DEFAULT_ACCENT_COLOR;

  return Number.parseInt(accent.slice(1), 16);
}
