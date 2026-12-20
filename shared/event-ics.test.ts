import { expect, test } from "vite-plus/test";
import { buildEventIcs } from "@/shared/event-ics";

const NOV_18 = Date.UTC(2026, 10, 18);
const NOV_19 = Date.UTC(2026, 10, 19);

function icsLines(schedule: Parameters<typeof buildEventIcs>[0]["schedule"]) {
  return buildEventIcs({
    uid: "u",
    stampedAt: NOV_18,
    title: "Gala",
    schedule,
    timeZone: "Pacific/Auckland",
  }).split("\r\n");
}

test("an all-day Event exports date-only entries", () => {
  const lines = icsLines({ startDate: NOV_18 });

  expect(lines).toContain("DTSTART;VALUE=DATE:20261118");
  expect(lines).toContain("DTEND;VALUE=DATE:20261119");
});

test("a timed Event exports the instants its org-local times name", () => {
  const lines = icsLines({ startDate: NOV_18, endDate: NOV_19, startTime: 19 * 60, endTime: 120 });

  expect(lines).toContain("DTSTART:20261118T060000Z");
  expect(lines).toContain("DTEND:20261118T130000Z");
});
