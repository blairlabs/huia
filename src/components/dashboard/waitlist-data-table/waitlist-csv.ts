import type { Doc } from "@/convex/_generated/dataModel";

export type WaitlistCsvEntry = Doc<"waitlistEntries">;

function escapeCsv(value: unknown): string {
  let text = value === undefined || value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (!/[",\n]/.test(text)) return text;
  return `"${text.replaceAll('"', '""')}"`;
}

function formatDate(value: number | undefined): string {
  return value ? new Date(value).toISOString() : "";
}

export function buildWaitlistCsv(rows: WaitlistCsvEntry[], options?: { includeHeader?: boolean }) {
  const includeHeader = options?.includeHeader ?? true;
  const lines = rows.map((row) =>
    [
      row.name,
      row.email,
      new Date(row._creationTime).toISOString(),
      formatDate(row.notifiedAt),
      row.notificationError ?? "",
    ]
      .map(escapeCsv)
      .join(","),
  );
  if (includeHeader) {
    lines.unshift(["Name", "Email", "Joined at", "Notified at", "Notification error"].join(","));
  }
  return lines.join("\n");
}

export function waitlistCsvFilename(eventSlug: string) {
  return `${eventSlug}-waitlist.csv`;
}

export function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
