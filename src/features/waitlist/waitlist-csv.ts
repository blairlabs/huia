import type { Doc } from "@/convex/_generated/dataModel";
import { buildCsv, csvFilename } from "@/lib/csv";

export type WaitlistCsvEntry = Doc<"waitlistEntries">;

function formatDate(value: number | undefined): string {
  return value ? new Date(value).toISOString() : "";
}

export function buildWaitlistCsv(rows: WaitlistCsvEntry[], options?: { includeHeader?: boolean }) {
  const headers = ["Name", "Email", "Joined at", "Notified at", "Notification error"];

  const data = rows.map((row) => [
    row.name,
    row.email,
    new Date(row._creationTime).toISOString(),
    formatDate(row.notifiedAt),
    row.notificationError ?? "",
  ]);

  return buildCsv(options?.includeHeader === false ? data : [headers, ...data]);
}

export function waitlistCsvFilename(eventSlug: string) {
  return csvFilename(eventSlug, "waitlist");
}
