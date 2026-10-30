import { formatAnswer } from "@/shared/template-variables";
import { sortBySurname } from "@/features/participants/participant-surname";

export const CHECK_IN_LIST_VARIANTS = [
  { value: "all", label: "All participants" },
  { value: "not-arrived", label: "Not yet arrived" },
  { value: "checked-in", label: "Checked in only" },
] as const;

export type CheckInListVariant = (typeof CHECK_IN_LIST_VARIANTS)[number]["value"];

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

export function isCheckInListVariant(value: string | null): value is CheckInListVariant {
  return CHECK_IN_LIST_VARIANTS.some((variant) => variant.value === value);
}

export function checkInListVariantLabel(variant: CheckInListVariant): string {
  return CHECK_IN_LIST_VARIANTS.find((option) => option.value === variant)?.label ?? variant;
}

export function isCheckedIn(
  registration: Pick<CheckInListRegistration, "ticket" | "checkedIn">,
): boolean {
  return registration.checkedIn ?? Boolean(registration.ticket?.checkedInAt);
}

export function checkInListRows<T extends CheckInListRegistration>(
  registrations: readonly T[],
  variant: CheckInListVariant,
): T[] {
  return sortBySurname(
    registrations.filter((registration) => {
      if (variant === "checked-in") return isCheckedIn(registration);

      if (variant === "not-arrived") return !isCheckedIn(registration);

      return true;
    }),
  );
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
