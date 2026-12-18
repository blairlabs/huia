import { formatDateTime } from "@/lib/format";

/** Table cell formatting an epoch-millisecond timestamp (`value`) in the given IANA `timeZone` with tabular numerals. */
export function DateTimeCell({ value, timeZone }: { value: number; timeZone: string }) {
  return <span className="whitespace-nowrap tabular-nums">{formatDateTime(value, timeZone)}</span>;
}
