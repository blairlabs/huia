import { expect, test } from "vite-plus/test";
import { DAY_MS, REGISTRATION_DAYS_WINDOW } from "@/shared/registration-days";
import { compareLastPeriods, fillRegistrationDays } from "@/features/overview/registration-series";
import { itemAt } from "@/shared/item-at-test-helper";

const today = Date.UTC(2026, 10, 16);

test("missing days are filled with zero so the chart spans the whole window", () => {
  const days = fillRegistrationDays([{ day: today - DAY_MS, count: 3 }], today);

  expect(days).toHaveLength(REGISTRATION_DAYS_WINDOW);
  expect(days.at(-1)).toEqual({ day: today, count: 0 });
  expect(days.at(-2)).toEqual({ day: today - DAY_MS, count: 3 });
  expect(itemAt(days, 0).day).toBe(today - (REGISTRATION_DAYS_WINDOW - 1) * DAY_MS);
});

test("a period is compared with the same length of time before it", () => {
  const days = fillRegistrationDays(
    [
      { day: today, count: 5 },
      { day: today - 30 * DAY_MS, count: 2 },
      { day: today - 31 * DAY_MS, count: 1 },
    ],
    today,
  );

  expect(compareLastPeriods(days, 30)).toEqual({ current: 5, previous: 3 });
});
