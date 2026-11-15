import { describe, expect, it } from "vite-plus/test";
import {
  buildWaitlistCsv,
  waitlistCsvFilename,
  type WaitlistCsvEntry,
} from "@/features/waitlist/waitlist-csv";

const ENTRY: WaitlistCsvEntry = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  _creationTime: Date.UTC(2026, 0, 2, 3, 4, 5),
  notifiedAt: Date.UTC(2026, 0, 3, 4, 5, 6),
};

describe("buildWaitlistCsv", () => {
  it("writes the waitlist columns in order", () => {
    expect(buildWaitlistCsv([ENTRY])).toBe(
      "Name,Email,Joined at,Notified at,Notification error\r\n" +
        "Ada Lovelace,ada@example.com,2026-01-02T03:04:05.000Z,2026-01-03T04:05:06.000Z,",
    );
  });

  it("records the notification error and leaves absent dates blank", () => {
    expect(
      buildWaitlistCsv([{ ...ENTRY, notifiedAt: undefined, notificationError: "Bounced" }]),
    ).toBe(
      "Name,Email,Joined at,Notified at,Notification error\r\n" +
        "Ada Lovelace,ada@example.com,2026-01-02T03:04:05.000Z,,Bounced",
    );
  });

  it("leaves the header off for a later chunk", () => {
    expect(buildWaitlistCsv([ENTRY], { includeHeader: false })).toBe(
      "Ada Lovelace,ada@example.com,2026-01-02T03:04:05.000Z,2026-01-03T04:05:06.000Z,",
    );
  });
});

describe("waitlistCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(waitlistCsvFilename("Spring Meetup")).toBe("spring-meetup-waitlist.csv");
  });
});
