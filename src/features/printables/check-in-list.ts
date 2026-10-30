import { formatAnswer } from "@/shared/template-variables";

export type CheckInListRegistration = {
  _id: string;
  attendeeName: string;
  attendeeEmail: string;
  fieldValues: Record<string, { value: string | boolean | null }>;
  ticket?: { checkedInAt?: number } | null;
  checkedIn?: boolean;
};

export type CheckInListField = {
  _id: string;
  label: string;
};

export type CheckInListEntry = {
  id: string;
  name: string;
  email: string;
  checkedIn: boolean;
  answers: string[];
};

export function isCheckedIn(
  registration: Pick<CheckInListRegistration, "ticket" | "checkedIn">,
): boolean {
  return registration.checkedIn ?? Boolean(registration.ticket?.checkedInAt);
}

export function buildCheckInListEntries(
  registrations: readonly CheckInListRegistration[],
  fields: readonly CheckInListField[],
): CheckInListEntry[] {
  return registrations.map((registration) => ({
    id: registration._id,
    name: registration.attendeeName,
    email: registration.attendeeEmail,
    checkedIn: isCheckedIn(registration),
    answers: fields.map((field) =>
      formatAnswer(registration.fieldValues[field._id]?.value ?? null),
    ),
  }));
}
