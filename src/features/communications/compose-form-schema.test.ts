import { afterEach, expect, test, vi } from "vite-plus/test";
import { composeFormSchema } from "@/features/communications/compose-form-schema";

afterEach(() => {
  vi.useRealTimers();
});

test.each([
  ["Pacific/Auckland", "2026-10-31T20:00:00Z"],
  ["America/New_York", "2026-11-01T14:00:00Z"],
])("reads the send time in the organisation's zone, %s", (timeZone, instant) => {
  vi.setSystemTime(new Date("2026-10-01T00:00:00Z"));

  expect(
    composeFormSchema(timeZone).parse({
      subject: "Doors open at six",
      schedule: true,
      scheduledAt: "2026-11-01T09:00",
    }).scheduledFor,
  ).toBe(Date.parse(instant));
});
