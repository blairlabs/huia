import { formatDateTime } from "@/lib/format";

export function DateTimeCell({ value, timeZone }: { value: number; timeZone: string }) {
  return <span className="whitespace-nowrap tabular-nums">{formatDateTime(value, timeZone)}</span>;
}
