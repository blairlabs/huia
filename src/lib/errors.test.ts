import { ConvexError } from "convex/values";
import { notFound, redirect } from "@tanstack/react-router";
import { describe, expect, it } from "vite-plus/test";
import {
  convexFunctionName,
  getUserErrorMessage,
  isUnexpectedError,
  isUserFacingConvexError,
} from "@/lib/errors";

const FALLBACK = "Something went wrong";

describe("getUserErrorMessage", () => {
  it("prefers ConvexError data", () => {
    expect(getUserErrorMessage({ data: " Not allowed " }, FALLBACK)).toBe("Not allowed");
  });

  it("shows the reason from a ConvexError thrown in the client", () => {
    expect(
      getUserErrorMessage(new ConvexError("That verification code is not correct"), FALLBACK),
    ).toBe("That verification code is not correct");
  });

  it("hides a plain Error message behind the fallback", () => {
    expect(getUserErrorMessage(new Error("internal detail"), FALLBACK)).toBe(FALLBACK);
  });

  it("reads the first issue of a zod argument error", () => {
    const data = { ZodError: [{ path: ["maxUses"], message: "Max uses must be a whole number" }] };
    expect(getUserErrorMessage({ data }, FALLBACK)).toBe("Max uses must be a whole number");
    expect(isUserFacingConvexError({ data })).toBe(true);
  });

  it("reads the message after Uncaught ConvexError", () => {
    const message = "[CONVEX M(events:update)] Server Error Uncaught ConvexError: Name is required";
    expect(getUserErrorMessage({ message }, FALLBACK)).toBe("Name is required");
  });

  it("cuts at a stack line", () => {
    const message =
      "Uncaught ConvexError: Name is required\n  at handler (../convex/events.ts:1:1)";

    expect(getUserErrorMessage({ message }, FALLBACK)).toBe("Name is required");
  });

  it("keeps a multi-line message up to the stack line", () => {
    const message = "Uncaught ConvexError: First\nSecond\n\n   at handler (x)";
    expect(getUserErrorMessage({ message }, FALLBACK)).toBe("First\nSecond");
  });

  it("cuts at an inline handler or client trailer", () => {
    expect(
      getUserErrorMessage({ message: "Uncaught ConvexError: Nope at handler (x)" }, FALLBACK),
    ).toBe("Nope");
    expect(
      getUserErrorMessage({ message: "Uncaught ConvexError: Nope Called by client" }, FALLBACK),
    ).toBe("Nope");
  });

  it("ignores a marker that is not preceded by whitespace", () => {
    expect(getUserErrorMessage({ message: "xUncaught ConvexError: Nope" }, FALLBACK)).toBe(
      FALLBACK,
    );
  });

  it("falls back for other errors", () => {
    expect(getUserErrorMessage(new Error("boom"), FALLBACK)).toBe(FALLBACK);
    expect(getUserErrorMessage("boom", FALLBACK)).toBe(FALLBACK);
  });

  it("finishes quickly on a long run of whitespace", () => {
    const message = `Uncaught ConvexError: ${"\n ".repeat(50_000)}`;
    expect(isUserFacingConvexError({ message })).toBe(false);
  });
});

describe("isUnexpectedError", () => {
  it("reports bugs", () => {
    expect(isUnexpectedError(new Error("Cannot read properties of undefined"))).toBe(true);
    expect(
      isUnexpectedError(
        new Error("[CONVEX M(registrations:register)] [Request ID: 1a2b] Server Error"),
      ),
    ).toBe(true);
  });

  it("skips failures the person can act on", () => {
    expect(isUnexpectedError(new ConvexError("This Event is full."))).toBe(false);
  });

  it("skips not-found pages and redirects", () => {
    expect(isUnexpectedError(notFound())).toBe(false);
    expect(isUnexpectedError(redirect({ to: "/login" }))).toBe(false);
  });
});

describe("convexFunctionName", () => {
  it("reads the function from a hidden Convex server error", () => {
    expect(
      convexFunctionName(
        new Error(
          "[CONVEX M(checkIns:checkIn)] [Request ID: 1a2b] Server Error\n  Called by client",
        ),
      ),
    ).toBe("checkIns:checkIn");
    expect(convexFunctionName(new Error("[CONVEX Q(events:getPublic)] Server Error"))).toBe(
      "events:getPublic",
    );
  });

  it("is undefined for other errors", () => {
    expect(convexFunctionName(new Error("boom"))).toBeUndefined();
    expect(convexFunctionName("[CONVEX M(a:b)]")).toBeUndefined();
  });
});
