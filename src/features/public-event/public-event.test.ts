import { describe, expect, it } from "vite-plus/test";
import { publicEventAvailability } from "@/features/public-event/public-event";

describe("publicEventAvailability", () => {
  it("is a preview for a Draft seen through its preview link", () => {
    expect(
      publicEventAvailability({
        mode: "preview",
        status: "draft",
        spotsRemaining: null,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "preview" });
  });

  it("is a preview for a Draft that reached the public route without a preview flag", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "draft",
        spotsRemaining: null,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "preview" });
  });

  it("opens the waitlist while the Event is on the waiting list", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "waitlist",
        spotsRemaining: null,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "waitlist-open" });
  });

  it("offers registration when the Event has unlimited capacity", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "accepting",
        spotsRemaining: null,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "accepting-available" });
  });

  it("offers registration while spots remain", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "accepting",
        spotsRemaining: 2,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "accepting-available" });
  });

  it("is full when no spots remain and the visitor's own seat holds are counted", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "accepting",
        spotsRemaining: 0,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "accepting-full" });
  });

  it("stays available while the visitor's keyed result is still a placeholder", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "accepting",
        spotsRemaining: 0,
        ownSeatHoldsCounted: false,
      }),
    ).toEqual({ kind: "accepting-available" });
  });

  it("is available to a visitor whose own seat hold is already counted back in", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "accepting",
        spotsRemaining: 1,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "accepting-available" });
  });

  it("is closed after the Event stops taking registrations", () => {
    expect(
      publicEventAvailability({
        mode: "public",
        status: "closed",
        spotsRemaining: null,
        ownSeatHoldsCounted: true,
      }),
    ).toEqual({ kind: "closed" });
  });
});
