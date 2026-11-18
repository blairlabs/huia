import type { Doc } from "@/convex/_generated/dataModel";
import { buildCsvTable, csvDateTimeHeader, csvFilename, formatCsvDateTime } from "@/lib/csv";

export type WaitlistCsvEntry = Pick<
  Doc<"waitlistEntries">,
  "name" | "email" | "_creationTime" | "notifiedAt" | "notificationError"
>;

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

export function waitlistCsvFilename(eventSlug: string) {
  return csvFilename(eventSlug, "waitlist");
}
