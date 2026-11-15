import { DAY_MS, REGISTRATION_DAYS_WINDOW } from "@/shared/registration-days";

export type RegistrationDay = { day: number; count: number };

export type PeriodComparison = { current: number; previous: number };

export function fillRegistrationDays(
  rows: ReadonlyArray<RegistrationDay>,
  today: number,
): RegistrationDay[] {
  const counts = new Map(rows.map((row) => [row.day, row.count]));

  return Array.from({ length: REGISTRATION_DAYS_WINDOW }, (_, index) => {
    const day = today - (REGISTRATION_DAYS_WINDOW - 1 - index) * DAY_MS;

    return { day, count: counts.get(day) ?? 0 };
  });
}

export function compareLastPeriods(
  days: ReadonlyArray<RegistrationDay>,
  length: number,
): PeriodComparison {
  const total = (slice: ReadonlyArray<RegistrationDay>) =>
    slice.reduce((sum, row) => sum + row.count, 0);

  return {
    current: total(days.slice(-length)),
    previous: total(days.slice(-length * 2, -length)),
  };
}
