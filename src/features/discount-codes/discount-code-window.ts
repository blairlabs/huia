import { dateTimeInputToTimestamp, formatDateTimeInputValue } from "@/lib/format";

export function timestampToInput(ts?: number): string {
  return ts === undefined ? "" : formatDateTimeInputValue(new Date(ts));
}

export function timestampFromInput(input: string, original?: number): number | undefined {
  return input === timestampToInput(original) ? original : dateTimeInputToTimestamp(input);
}
