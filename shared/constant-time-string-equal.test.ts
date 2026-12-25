import { describe, expect, it } from "vite-plus/test";
import { constantTimeStringEqual } from "@/shared/constant-time-string-equal";

describe("constantTimeStringEqual", () => {
  it("accepts identical strings", () => {
    expect(constantTimeStringEqual("123456", "123456")).toBe(true);
  });

  it("rejects a mismatch at the first character", () => {
    expect(constantTimeStringEqual("923456", "123456")).toBe(false);
  });

  it("rejects a mismatch at the last character", () => {
    expect(constantTimeStringEqual("123459", "123456")).toBe(false);
  });

  it("rejects an entered string that is a prefix of the stored one", () => {
    expect(constantTimeStringEqual("12345", "123456")).toBe(false);
  });

  it("rejects an entered string that extends the stored one", () => {
    expect(constantTimeStringEqual("1234567", "123456")).toBe(false);
  });

  it("rejects a trailing NUL that pads to the same characters", () => {
    expect(constantTimeStringEqual("123456\0", "123456")).toBe(false);
  });

  it("rejects an empty string against a non-empty one, in either order", () => {
    expect(constantTimeStringEqual("", "123456")).toBe(false);
    expect(constantTimeStringEqual("123456", "")).toBe(false);
  });

  it("accepts two empty strings, which are identical", () => {
    expect(constantTimeStringEqual("", "")).toBe(true);
  });
});
