import { describe, expect, it } from "vite-plus/test";
import { publicEventAvailability } from "@/features/public-event/public-event";

describe("publicEventAvailability", () => {
  it.each([
    ["preview", "draft", null, true, "preview"],
    ["public", "draft", null, true, "preview"],
    ["public", "waitlist", null, true, "waitlist-open"],
    ["public", "open", null, true, "open-available"],
    ["public", "open", 0, true, "open-full"],
    ["public", "open", 0, false, "open-available"],
    ["public", "open", 1, true, "open-available"],
    ["public", "closed", null, true, "closed"],
  ] as const)(
    "a %s %s Event with %s spots (own holds counted: %s) is %s",
    (mode, status, spotsRemaining, ownSeatHoldsCounted, kind) => {
      expect(
        publicEventAvailability({ mode, status, spotsRemaining, ownSeatHoldsCounted }),
      ).toEqual({ kind });
    },
  );
});
