import { describe, expect, it } from "vite-plus/test";
import { publicEventAvailability } from "@/features/public-event/public-event";

describe("publicEventAvailability", () => {
  it.each([
    ["preview", "draft", false, true, "preview"],
    ["public", "draft", false, true, "preview"],
    ["public", "waitlist", false, true, "waitlist-open"],
    ["public", "open", false, true, "open-available"],
    ["public", "open", true, true, "open-full"],
    ["public", "open", true, false, "open-available"],
    ["public", "closed", false, true, "closed"],
  ] as const)(
    "a %s %s Event with isFull %s (own holds counted: %s) is %s",
    (mode, status, isFull, ownSeatHoldsCounted, kind) => {
      expect(publicEventAvailability({ mode, status, isFull, ownSeatHoldsCounted })).toEqual({
        kind,
      });
    },
  );
});
