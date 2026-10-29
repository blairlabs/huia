import { describe, expect, it } from "vitest";
import { isEventFullForVisitor } from "./public-event";

describe("isEventFullForVisitor", () => {
  it("is Full when there is no submission key and no spots remain", () => {
    expect(
      isEventFullForVisitor({
        spotsRemaining: 0,
        hasSubmissionKey: false,
        keyedResultPending: false,
      }),
    ).toBe(true);
  });

  it("is not Full while the visitor's keyed result is still loading", () => {
    expect(
      isEventFullForVisitor({
        spotsRemaining: 0,
        hasSubmissionKey: true,
        keyedResultPending: true,
      }),
    ).toBe(false);
  });

  it("is Full when the keyed result has loaded with no spots remaining", () => {
    expect(
      isEventFullForVisitor({
        spotsRemaining: 0,
        hasSubmissionKey: true,
        keyedResultPending: false,
      }),
    ).toBe(true);
  });

  it("is not Full when the keyed result has loaded with a spot left", () => {
    expect(
      isEventFullForVisitor({
        spotsRemaining: 1,
        hasSubmissionKey: true,
        keyedResultPending: false,
      }),
    ).toBe(false);
  });
});
