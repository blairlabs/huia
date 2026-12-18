import type { Doc } from "@/convex/_generated/dataModel";
import { buildCsvTable, csvDateTimeHeader, csvFilename, formatCsvDateTime } from "@/lib/csv";

/** Waitlist Entry fields needed for CSV export: name, email, join time, notification time and notification error. */
export type WaitlistCsvEntry = Pick<
  Doc<"waitlistEntries">,
  "name" | "email" | "_creationTime" | "notifiedAt" | "notificationError"
>;

/** Build a CSV with Name, Email, Joined at, Notified at and Notification error columns, formatting datetimes in the Organisation's time zone and including the header unless includeHeader is false. */
export function buildWaitlistCsv(
  entries: WaitlistCsvEntry[],
  timeZone: string,
  options?: { includeHeader?: boolean },
) {
  const headers = [
    "Name",
    "Email",
    csvDateTimeHeader("Joined at", timeZone),
    csvDateTimeHeader("Notified at", timeZone),
    "Notification error",
  ];

  const rows = entries.map((entry) => [
    entry.name,
    entry.email,
    formatCsvDateTime(entry._creationTime, timeZone),
    formatCsvDateTime(entry.notifiedAt, timeZone),
    entry.notificationError ?? "",
  ]);

  return buildCsvTable(headers, rows, options);
}

/** CSV filename derived from the Event slug with a waitlist suffix. */
export function waitlistCsvFilename(eventSlug: string) {
  return csvFilename(eventSlug, "waitlist");
}
