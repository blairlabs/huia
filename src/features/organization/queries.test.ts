import { expect, test } from "vite-plus/test";
import { publicEventsNow } from "@/features/organization/queries";
import { todayInTimeZone } from "@/shared/time-zone";

test("rounding `now` for the public Events query keeps every zone's calendar day", () => {
  const zones = [
    "Pacific/Auckland",
    "Pacific/Chatham",
    "Asia/Kathmandu",
    "Australia/Lord_Howe",
    "America/St_Johns",
    "UTC",
  ];

  const start = Date.UTC(2026, 3, 4, 0, 0, 30);
  const mismatches: string[] = [];

  for (const zone of zones) {
    for (let now = start; now < start + 2 * 86_400_000; now += 60_000) {
      if (todayInTimeZone(zone, publicEventsNow(now)) !== todayInTimeZone(zone, now)) {
        mismatches.push(`${zone} ${new Date(now).toISOString()}`);
      }
    }
  }

  expect(mismatches).toEqual([]);
  expect(publicEventsNow(Date.UTC(2026, 0, 1, 10, 14, 59))).toBe(Date.UTC(2026, 0, 1, 10));
});
