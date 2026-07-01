import Papa from "papaparse";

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
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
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
  if (data.length === 0) return "";
  return Papa.unparse(data, { escapeFormulae: true });
}

export function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function csvFilename(slug: string) {
  return `${
    slug
      .replace(/[^a-z0-9-]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "event"
  }-participants.csv`;
}
