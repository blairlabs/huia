import { buildCsvTable, csvDateTimeHeader, csvFilename, formatCsvDateTime } from "@/lib/csv";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { CheckInSession } from "@/shared/check-in-sessions";
import { centsToPrice, CURRENCY_CODE } from "@/shared/money";
import { isSelectAnswer, selectAnswerLabel } from "@/shared/participant-answers";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import type { ParticipantFieldOption } from "@/shared/participant-fields";
import { isPhoneAnswer } from "@/shared/phone";

type CsvField = {
  _id: string;
  label: string;
  options?: ParticipantFieldOption[];
};

type CsvSession = Pick<CheckInSession, "id" | "name">;

/** Registration row shape needed to build the Participant CSV export. */
export type CsvRegistration = { _id: string } & Pick<
  FunctionReturnType<typeof api.registrations.exportByIds>[number],
  | "_creationTime"
  | "attendeeName"
  | "attendeeEmail"
  | "checkedIn"
  | "checkedInSessionIds"
  | "fieldValues"
  | "amountPaidCents"
  | "discountCode"
>;

function csvValue(
  value: ParticipantAnswerValue | undefined,
  options?: ParticipantFieldOption[],
): string {
  if (value === true) return "TRUE";

  if (value === false) return "FALSE";

  if (value === null || value === undefined) return "";

  if (isPhoneAnswer(value)) return value.e164;

  if (isSelectAnswer(value)) return selectAnswerLabel(options, value);

  return value;
}

/** Build a CSV table of Registrations with registration times in the supplied time zone, payment details, field answers, and either per-session or single check-in columns. */
export function buildParticipantsCsv(
  registrations: CsvRegistration[],
  fields: CsvField[],
  timeZone: string,
  options: { includeHeader?: boolean; checkInSessions?: readonly CsvSession[] } = {},
) {
  const sessions = options.checkInSessions ?? [];
  const multiSession = sessions.length > 1;

  const checkInHeaders = multiSession
    ? sessions.map((session) => `Check-in: ${session.name}`)
    : ["Checked in"];

  const headers = [
    "Registration ID",
    "Name",
    "Email",
    csvDateTimeHeader("Registered at", timeZone),
    ...checkInHeaders,
    `Amount paid (${CURRENCY_CODE})`,
    "Discount code",
    ...fields.map((field) => field.label),
  ];

  const rows = registrations.map((reg) => {
    const checkedInSessions = new Set(reg.checkedInSessionIds);

    const checkInCells = multiSession
      ? sessions.map((session) => (checkedInSessions.has(session.id) ? "TRUE" : "FALSE"))
      : [reg.checkedIn ? "TRUE" : "FALSE"];

    return [
      reg._id,
      reg.attendeeName,
      reg.attendeeEmail,
      formatCsvDateTime(reg._creationTime, timeZone),
      ...checkInCells,
      reg.amountPaidCents === null ? "" : centsToPrice(reg.amountPaidCents).toFixed(2),
      reg.discountCode ?? "",
      ...fields.map((field) => csvValue(reg.fieldValues[field._id]?.value, field.options)),
    ];
  });

  return buildCsvTable(headers, rows, options);
}

/** Build the download filename for an Event's Participant CSV export. */
export function participantsCsvFilename(slug: string) {
  return csvFilename(slug, "participants");
}
