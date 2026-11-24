import { expect, test } from "vite-plus/test";
import { googleCalendarUrl, outlookCalendarUrl } from "@/shared/event-calendar-links";
import type { EventCalendarDetails } from "@/shared/event-ics";

const NOV_18 = Date.UTC(2026, 10, 18);
const NOV_20 = Date.UTC(2026, 10, 20);

function details(schedule: EventCalendarDetails["schedule"]): EventCalendarDetails {
  return { title: "Gala", schedule, timeZone: "Pacific/Auckland" };
}

function googleParams(schedule: EventCalendarDetails["schedule"]) {
  return new URL(googleCalendarUrl(details(schedule))).searchParams;
}

function outlookParams(schedule: EventCalendarDetails["schedule"]) {
  return new URL(outlookCalendarUrl(details(schedule))).searchParams;
}

test("an all-day Event links to whole days with an exclusive end date", () => {
  expect(googleParams({ startDate: NOV_18 }).get("dates")).toBe("20261118/20261119");

  const outlook = outlookParams({ startDate: NOV_18, endDate: NOV_20 });

  expect(outlook.get("startdt")).toBe("2026-11-18");
  expect(outlook.get("enddt")).toBe("2026-11-21");
  expect(outlook.get("allday")).toBe("true");
});

test("a timed Event links to the instants its org-local times name", () => {
  const schedule = { startDate: NOV_18, startTime: 19 * 60, endTime: 21 * 60 + 30 };

  expect(googleParams(schedule).get("dates")).toBe("20261118T060000Z/20261118T083000Z");

  const outlook = outlookParams(schedule);

  expect(outlook.get("startdt")).toBe("2026-11-18T06:00:00Z");
  expect(outlook.get("enddt")).toBe("2026-11-18T08:30:00Z");
  expect(outlook.has("allday")).toBe(false);
});

test("a timed Event without an end time ends when it starts, or after its last day", () => {
  expect(googleParams({ startDate: NOV_18, startTime: 19 * 60 }).get("dates")).toBe(
    "20261118T060000Z/20261118T060000Z",
  );

  expect(
    outlookParams({ startDate: NOV_18, endDate: NOV_20, startTime: 19 * 60 }).get("enddt"),
  ).toBe("2026-11-20T11:00:00Z");
});

test("calendar links carry the title, location and description with spaces as %20", () => {
  const input = {
    ...details({ startDate: NOV_18 }),
    title: "Harbour Tech & Friends",
    location: "Shed 6, Wellington",
    description: "https://huia.test/t/abc",
  };

  const google = googleCalendarUrl(input);
  const outlook = new URL(outlookCalendarUrl(input)).searchParams;

  expect(google).toContain("text=Harbour%20Tech%20%26%20Friends");
  expect(google).not.toContain("+");
  expect(new URL(google).searchParams.get("details")).toBe("https://huia.test/t/abc");
  expect(outlook.get("subject")).toBe("Harbour Tech & Friends");
  expect(outlook.get("location")).toBe("Shed 6, Wellington");
  expect(outlookCalendarUrl(input)).toMatch(
    /^https:\/\/outlook\.live\.com\/calendar\/0\/deeplink\/compose\?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&/,
  );
});
