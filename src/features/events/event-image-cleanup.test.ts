import { expect, test } from "vite-plus/test";
import { eventImageCleanupNotice } from "@/features/events/event-image-cleanup";

test("a cleanup message repeating the upload message adds no second notice", () => {
  expect(eventImageCleanupNotice("Event not found", "Event not found")).toBeNull();
});

test("a cleanup failure with no user-facing message gets the cleanup label", () => {
  expect(
    eventImageCleanupNotice(
      "Could not upload event image",
      "Could not clean up the failed event image upload",
    ),
  ).toBe("Could not clean up the failed event image upload");
});

test("a cleanup message that differs from the upload message is labelled as cleanup", () => {
  expect(eventImageCleanupNotice("Could not upload event image", "Event not found")).toBe(
    "Could not clean up the failed event image upload: Event not found",
  );
});
