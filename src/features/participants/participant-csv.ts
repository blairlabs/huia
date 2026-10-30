import { buildCsvTable, csvFilename } from "@/lib/csv";

type CsvField = {
  _id: string;
  label: string;
};

export type CsvRegistration = {
  _id: string;
  attendeeName: string;
  attendeeEmail: string;
  checkedIn: boolean;
  fieldValues: Record<
    string,
    {
      value: string | boolean | null;
    }
  >;
};

export const REGISTRATION_ID_HEADER = "Registration ID";

function csvValue(value: string | boolean | null | undefined): string {
  if (value === true) return "TRUE";

  if (value === false) return "FALSE";

  return value ?? "";
}

export function buildParticipantsCsv(
  registrations: CsvRegistration[],
  fields: CsvField[],
  options: { includeHeader?: boolean } = {},
) {
  const headers = [
    REGISTRATION_ID_HEADER,
    "Name",
    "Email",
    "Checked in",
    ...fields.map((field) => field.label),
  ];

  const rows = registrations.map((reg) => [
    reg._id,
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
