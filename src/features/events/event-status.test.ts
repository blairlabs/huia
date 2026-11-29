import { describe, expect, it } from "vite-plus/test";
import { publishDate, suggestedPublishTarget } from "@/features/events/event-status";

const TODAY = Date.UTC(2027, 2, 14);
const DAY_MS = 24 * 60 * 60 * 1000;

describe("suggested publish target", () => {
  it("suggests opening registrations while the event is still to come", () => {
    const date = publishDate({ startDate: TODAY + DAY_MS }, TODAY);

    expect(date).toBe("upcoming");
    expect(suggestedPublishTarget(date)).toBe("open");
  });

  it("still suggests opening registrations on the event's last day", () => {
    const date = publishDate({ startDate: TODAY - DAY_MS, endDate: TODAY }, TODAY);

    expect(suggestedPublishTarget(date)).toBe("open");
  });

  it("suggests the waitlist once the event's last day has passed", () => {
    const date = publishDate({ startDate: TODAY - 2 * DAY_MS, endDate: TODAY - DAY_MS }, TODAY);

    expect(date).toBe("past");
    expect(suggestedPublishTarget(date)).toBe("waitlist");
  });

  it("suggests the waitlist while the event has no start date", () => {
    const date = publishDate({}, TODAY);

    expect(date).toBe("unset");
    expect(suggestedPublishTarget(date)).toBe("waitlist");
  });
});
