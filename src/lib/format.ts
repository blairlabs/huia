const dateTimeFormat = new Intl.DateTimeFormat("en-NZ", {
  dateStyle: "full",
  timeStyle: "short",
});

const dateFormat = new Intl.DateTimeFormat("en-NZ", { dateStyle: "medium" });

export function formatDateTime(ts?: number): string {
  return ts ? dateTimeFormat.format(new Date(ts)) : "";
}

export function formatDate(ts?: number): string {
  return ts ? dateFormat.format(new Date(ts)) : "";
}

/** A human range like "12 Mar 2026 – 14 Mar 2026" or a single datetime. */
export function formatEventDates(start?: number, end?: number): string {
  if (!start && !end) return "Date to be announced";
  if (start && end) return `${formatDateTime(start)} – ${formatDateTime(end)}`;
  return formatDateTime(start ?? end);
}
