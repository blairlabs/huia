import { buildCsvTable, csvDateTimeHeader, csvFilename, formatCsvDateTime } from "@/lib/csv";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { centsToPrice, CURRENCY_CODE } from "@/shared/money";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";

type CsvField = {
  _id: string;
  label: string;
};

export type CsvRegistration = { _id: string } & Pick<
  FunctionReturnType<typeof api.registrations.exportByIds>[number],
  | "_creationTime"
  | "attendeeName"
  | "attendeeEmail"
  | "checkedIn"
  | "fieldValues"
  | "amountPaidCents"
  | "discountCode"
>;

function csvValue(value: ParticipantAnswerValue | undefined): string {
  if (value === true) return "TRUE";

  if (value === false) return "FALSE";

  return value ?? "";
}

export function buildParticipantsCsv(
  registrations: CsvRegistration[],
  fields: CsvField[],
  timeZone: string,
  options: { includeHeader?: boolean } = {},
) {
  const headers = [
    "Registration ID",
    "Name",
    "Email",
    csvDateTimeHeader("Registered at", timeZone),
    "Checked in",
    `Amount paid (${CURRENCY_CODE})`,
    "Discount Code",
    ...fields.map((field) => field.label),
  ];

  const rows = registrations.map((reg) => [
    reg._id,
    reg.attendeeName,
    reg.attendeeEmail,
    formatCsvDateTime(reg._creationTime, timeZone),
    reg.checkedIn ? "TRUE" : "FALSE",
    reg.amountPaidCents === null ? "" : centsToPrice(reg.amountPaidCents).toFixed(2),
    reg.discountCode ?? "",
    ...fields.map((field) => csvValue(reg.fieldValues[field._id]?.value)),
  ]);

  return buildCsvTable(headers, rows, options);
}

export function participantsCsvFilename(slug: string) {
  return csvFilename(slug, "participants");
}
