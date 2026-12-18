import { DAY_MS, REGISTRATION_DAYS_WINDOW } from "@/shared/registration-days";

/** Registration count for one UTC-encoded calendar day bucket. */
export type RegistrationDay = { day: number; count: number };

/** Registration totals for the current period and the equally long period immediately before it. */
export type PeriodComparison = { current: number; previous: number };

/** Expands sparse daily registration rows into a full window ending at `today`, filling missing days with zero. */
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

/** Sums the last `length` days and the preceding `length` days into current and previous totals. */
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
