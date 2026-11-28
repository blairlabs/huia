import { describe, expect, it } from "vite-plus/test";
import { suggestedPublishTarget } from "@/features/events/event-status";

describe("suggested publish target", () => {
  it("suggests opening registrations once the event has a start date", () => {
    expect(suggestedPublishTarget({ startDate: Date.UTC(2027, 2, 14) })).toBe("open");
  });

  it("suggests the waitlist while the event has no start date", () => {
    expect(suggestedPublishTarget({})).toBe("waitlist");
  });
});
