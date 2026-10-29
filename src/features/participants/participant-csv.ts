import { buildCsv, csvFilename } from "@/lib/csv";

type CsvField = {
  _id: string;
  label: string;
};

export type CsvRegistration = {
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
  const headers = ["Name", "Email", "Checked in", ...fields.map((field) => field.label)];

  const rows = registrations.map((reg) => [
    reg.attendeeName,
    reg.attendeeEmail,
    reg.checkedIn ? "TRUE" : "FALSE",
    ...fields.map((field) => csvValue(reg.fieldValues[field._id]?.value)),
  ]);

  const data = options.includeHeader === false ? rows : [headers, ...rows];

  return buildCsv(data);
}

export function participantsCsvFilename(slug: string) {
  return csvFilename(slug, "participants");
}
