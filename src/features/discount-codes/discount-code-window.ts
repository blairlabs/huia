import { dateTimeInputToTimestamp, formatDateTimeInputValue } from "@/lib/format";

/** Formats a stored timestamp for a date-time input in the Organisation's `timeZone`, or an empty string when unset. */
export function timestampToInput(ts: number | undefined, timeZone: string): string {
  return ts === undefined ? "" : formatDateTimeInputValue(ts, timeZone);
}

/** Parses a date-time input in the Organisation's `timeZone` back to a timestamp, returning the original unchanged so an untouched field keeps sub-minute precision. */
export function timestampFromInput(
  input: string,
  timeZone: string,
  original?: number,
): number | undefined {
  return input === timestampToInput(original, timeZone)
    ? original
    : dateTimeInputToTimestamp(input, timeZone);
}
