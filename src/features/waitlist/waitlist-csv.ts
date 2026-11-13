import type { Doc } from "@/convex/_generated/dataModel";
import { buildCsvTable, csvFilename } from "@/lib/csv";

export type WaitlistCsvEntry = Pick<
  Doc<"waitlistEntries">,
  "name" | "email" | "_creationTime" | "notifiedAt" | "notificationError"
>;

function formatDate(value: number | undefined): string {
  return value ? new Date(value).toISOString() : "";
}

export function buildWaitlistCsv(
  entries: WaitlistCsvEntry[],
  options?: { includeHeader?: boolean },
) {
  const headers = ["Name", "Email", "Joined at", "Notified at", "Notification error"];

  const rows = entries.map((entry) => [
    entry.name,
    entry.email,
    new Date(entry._creationTime).toISOString(),
    formatDate(entry.notifiedAt),
    entry.notificationError ?? "",
  ]);

  return buildCsvTable(headers, rows, options);
}

export function waitlistCsvFilename(eventSlug: string) {
  return csvFilename(eventSlug, "waitlist");
}
