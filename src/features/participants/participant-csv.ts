import { buildCsvTable, csvFilename } from "@/lib/csv";
import type { AnswerValue, Registration } from "@/features/participants/participant-types";

type CsvField = {
  _id: string;
  label: string;
};

export type CsvRegistration = Pick<Registration, "attendeeName" | "attendeeEmail"> & {
  checkedIn: boolean;
  fieldValues: Record<string, { value: AnswerValue }>;
};

function csvValue(value: AnswerValue | undefined): string {
  if (value === true) return "TRUE";

  if (value === false) return "FALSE";

  return value ?? "";
}

export function buildParticipantsCsv(
  registrations: CsvRegistration[],
  fields: CsvField[],
  options: { includeHeader?: boolean } = {},
) {
  const headers = ["Name", "Email", "Checked in", ...fields.map((field) => field.label)];

  const rows = registrations.map((reg) => [
    reg.attendeeName,
    reg.attendeeEmail,
    reg.checkedIn ? "TRUE" : "FALSE",
    ...fields.map((field) => csvValue(reg.fieldValues[field._id]?.value)),
  ]);

  return buildCsvTable(headers, rows, options);
}

export function participantsCsvFilename(slug: string) {
  return csvFilename(slug, "participants");
}
