const dateTimeFormat = new Intl.DateTimeFormat("en-NZ", {
  dateStyle: "full",
  timeStyle: "short",
});

function formatDateTime(ts?: number): string {
  return ts ? dateTimeFormat.format(new Date(ts)) : "";
}

export function formatEventDates(start?: number, end?: number): string {
  if (!start && !end) return "Date to be announced";
  if (start && end) return `${formatDateTime(start)} – ${formatDateTime(end)}`;
  return formatDateTime(start ?? end);
}
