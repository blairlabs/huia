import { describe, expect, it } from "vite-plus/test";
import {
  buildWaitlistCsv,
  waitlistCsvFilename,
  type WaitlistCsvEntry,
} from "@/features/waitlist/waitlist-csv";

const TIME_ZONE = "Pacific/Auckland";

const ENTRY: WaitlistCsvEntry = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  _creationTime: Date.UTC(2026, 0, 2, 3, 4, 5),
  notifiedAt: Date.UTC(2026, 0, 3, 4, 5, 6),
};

describe("buildWaitlistCsv", () => {
  it("writes the waitlist columns in order", () => {
    expect(buildWaitlistCsv([ENTRY], TIME_ZONE)).toBe(
      "Name,Email,Joined at (Pacific/Auckland),Notified at (Pacific/Auckland),Notification error\r\n" +
        "Ada Lovelace,ada@example.com,2026-01-02 16:04,2026-01-03 17:05,",
    );
  });

  it("records the notification error and leaves absent dates blank", () => {
    expect(
      buildWaitlistCsv(
        [{ ...ENTRY, notifiedAt: undefined, notificationError: "Bounced" }],
        TIME_ZONE,
      ),
    ).toBe(
      "Name,Email,Joined at (Pacific/Auckland),Notified at (Pacific/Auckland),Notification error\r\n" +
        "Ada Lovelace,ada@example.com,2026-01-02 16:04,,Bounced",
    );
  });

  it("leaves the header off for a later chunk", () => {
    expect(buildWaitlistCsv([ENTRY], TIME_ZONE, { includeHeader: false })).toBe(
      "Ada Lovelace,ada@example.com,2026-01-02 16:04,2026-01-03 17:05,",
    );
  });
});

describe("waitlistCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(waitlistCsvFilename("Spring Meetup")).toBe("spring-meetup-waitlist.csv");
  });
});
