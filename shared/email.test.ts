import { describe, expect, it } from "vite-plus/test";
import { isValidEmail } from "@/shared/email";

describe("isValidEmail", () => {
  it("accepts ordinary addresses", () => {
    expect(isValidEmail("a@example.com")).toBe(true);
    expect(isValidEmail("first.last+tag@mail.example.co.nz")).toBe(true);
    expect(isValidEmail("o'brien@example.com")).toBe(true);
    expect(isValidEmail("zoë@māori.example")).toBe(true);
  });

  it("rejects addresses without a local part, domain, or dot", () => {
    for (const email of ["", "example.com", "@example.com", "a@", "a@example", "a@@example.com"]) {
      expect(isValidEmail(email)).toBe(false);
    }
  });

  it("rejects whitespace and empty domain labels", () => {
    for (const email of [
      "a b@example.com",
      "a@exa mple.com",
      "a@.com",
      "a@example..com",
      "a@example.",
    ]) {
      expect(isValidEmail(email)).toBe(false);
    }
  });

  it("rejects angle brackets and other address delimiters on either side of the @", () => {
    for (const delimiter of '<>()[]",:;\\') {
      for (const email of [
        `a${delimiter}@example.com`,
        `a@exam${delimiter}ple.com`,
        `a@example.com${delimiter}`,
      ]) {
        expect(isValidEmail(email)).toBe(false);
      }
    }
  });

  it("rejects addresses over 254 characters", () => {
    expect(isValidEmail(`${"a".repeat(250)}@b.co`)).toBe(false);
  });

  it("finishes quickly on a long run of dots", () => {
    expect(isValidEmail(`a@${".".repeat(100_000)}`)).toBe(false);
  });
});
