import { Data, Result } from "effect";
import type { Doc } from "@/convex/_generated/dataModel";
import {
  buildCsvTable,
  csvDateTimeHeader,
  csvFilename,
  formatCsvDateTime,
  normalizeCsvHeader,
  parseCsvFile,
} from "@/lib/csv";
import type { CsvParseError } from "@/lib/csv";
import { waitlistNotificationError } from "@/shared/waitlist-notification-failure";
import type { WaitlistNotificationFailureSource } from "@/shared/waitlist-notification-failure";

/** Waitlist Entry fields needed for CSV export: name, email, join time, when they were last notified and notification error. */
export type WaitlistCsvEntry = Pick<
  Doc<"waitlistEntries">,
  "name" | "email" | "_creationTime" | "notifiedAt"
> &
  WaitlistNotificationFailureSource;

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
    waitlistNotificationError(entry) ?? "",
  ]);

  return buildCsvTable(headers, rows, options);
}

/** CSV filename derived from the Event slug with a waitlist suffix. */
export function waitlistCsvFilename(eventSlug: string) {
  return csvFilename(eventSlug, "waitlist");
}

/** Waitlist Entry row parsed from an import CSV. */
export type WaitlistImportRow = {
  rowNumber: number;
  name: string;
  email: string;
};

/** Parsed Waitlist import CSV: its filename and non-blank rows. */
export type WaitlistImportCsv = {
  filename: string;
  rows: WaitlistImportRow[];
};

/** Failure when a Waitlist import CSV lacks a Name or Email column. */
export class WaitlistCsvColumnsMissing extends Data.TaggedError("WaitlistCsvColumnsMissing")<{
  readonly operation: "parseWaitlistCsv";
  readonly reason: "MissingColumns";
  readonly filename: string;
  readonly missingColumns: readonly ("Name" | "Email")[];
  readonly message: string;
}> {}

/**
 * Parses a Waitlist import CSV with Name and Email columns (including common aliases).
 *
 * @returns The non-blank rows ready for `waitlist.importBatch`, or fails with `CsvParseError` when the file cannot be read or parsed, or `WaitlistCsvColumnsMissing` when the Name or Email column is absent.
 */
export async function parseWaitlistCsv(
  file: File,
): Promise<Result.Result<WaitlistImportCsv, CsvParseError | WaitlistCsvColumnsMissing>> {
  const parsed = await parseCsvFile(file);

  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);

  const headers = parsed.success.headers.map(normalizeCsvHeader);

  const nameIndex = headers.findIndex((header) =>
    ["name", "fullname", "waitlistname"].includes(header),
  );

  const emailIndex = headers.findIndex((header) =>
    ["email", "emailaddress", "waitlistemail"].includes(header),
  );

  const missingColumns: ("Name" | "Email")[] = [];

  if (nameIndex === -1) missingColumns.push("Name");

  if (emailIndex === -1) missingColumns.push("Email");

  if (missingColumns.length > 0) {
    return Result.fail(
      new WaitlistCsvColumnsMissing({
        operation: "parseWaitlistCsv",
        reason: "MissingColumns",
        filename: parsed.success.filename,
        missingColumns,
        message: `Waitlist CSV is missing columns: ${missingColumns.join(", ")}`,
      }),
    );
  }

  return Result.succeed({
    filename: parsed.success.filename,
    rows: parsed.success.rows
      .map((row, index) => ({
        rowNumber: index + 2,
        name: row[nameIndex] ?? "",
        email: row[emailIndex] ?? "",
      }))
      .filter((row) => row.name.trim() || row.email.trim()),
  });
}
