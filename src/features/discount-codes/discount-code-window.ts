import { dateTimeInputToTimestamp, formatDateTimeInputValue } from "@/lib/format";

/** Formats a stored timestamp for a date-time input, or an empty string when unset. */
export function timestampToInput(ts?: number): string {
  return ts === undefined ? "" : formatDateTimeInputValue(new Date(ts));
}

/** Parses a date-time input back to a timestamp, returning the original unchanged so an untouched field keeps sub-minute precision. */
export function timestampFromInput(input: string, original?: number): number | undefined {
  return input === timestampToInput(original) ? original : dateTimeInputToTimestamp(input);
}
