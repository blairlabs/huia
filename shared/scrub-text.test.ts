import { describe, expect, it } from "vite-plus/test";
import { scrubText, scrubUrl } from "@/shared/scrub-text";

const ORIGIN = "https://huia.example";

describe("scrubUrl", () => {
  it("hides the Ticket token in the path", () => {
    expect(scrubUrl(`${ORIGIN}/t/tok_secret123`)).toBe(`${ORIGIN}/t/:token`);
  });

  it("drops query strings and fragments that carry credentials", () => {
    expect(scrubUrl(`${ORIGIN}/events/fair/success?cs=cs_live_abc`)).toBe(
      `${ORIGIN}/events/fair/success`,
    );
    expect(scrubUrl(`${ORIGIN}/events/fair/preview?token=prev_abc`)).toBe(
      `${ORIGIN}/events/fair/preview`,
    );
    expect(scrubUrl(`${ORIGIN}/auth/callback?code=c0de&state=st4te`)).toBe(
      `${ORIGIN}/auth/callback`,
    );
    expect(scrubUrl(`${ORIGIN}/t/tok_secret123#qr`)).toBe(`${ORIGIN}/t/:token`);
  });

  it("works on relative paths", () => {
    expect(scrubUrl("/t/tok_secret123?print=1")).toBe("/t/:token");
  });
});

describe("scrubText", () => {
  it("cuts what follows a Convex server error over HTTP, which has no function name", () => {
    expect(
      scrubText(
        '[Request ID: 1a2b] Server Error\nArgumentValidationError: {token: "tok_secret123"}',
      ),
    ).toBe("[Request ID: 1a2b] Server Error");
  });

  it("redacts email addresses, Ticket tokens and query strings inside a message", () => {
    expect(
      scrubText(`ada.lovelace+fair@example.co.nz failed at ${ORIGIN}/t/tok_secret123?cs=cs_1 now`),
    ).toBe(`[email] failed at ${ORIGIN}/t/:token now`);
  });

  it("redacts the whole address when its local part has an accent or punctuation", () => {
    expect(
      scrubText("No ticket for o'brien@example.com, zoë@example.com or a/b=c@example.com"),
    ).toBe("No ticket for [email], [email] or [email]");
  });

  it("redacts both of two joined addresses", () => {
    expect(scrubText("ana@example.com/ben@example.com")).not.toMatch(/ana|ben/);
  });

  it("drops the whole query string when it holds an address and a credential", () => {
    expect(scrubText(`url=${ORIGIN}/auth/callback?email=ana@example.com&code=c0de failed`)).toBe(
      `url=${ORIGIN}/auth/callback failed`,
    );
  });

  it("drops query strings from relative URLs inside a message", () => {
    expect(scrubText("Failed to load /auth/callback?code=c0de&state=st4te")).toBe(
      "Failed to load /auth/callback",
    );
    expect(scrubText("Failed to load /t/tok_secret123?cs=cs_1")).toBe("Failed to load /t/:token");
    expect(scrubText("Failed to load /events/fair/preview#token=prev_abc")).toBe(
      "Failed to load /events/fair/preview",
    );
  });

  it("keeps only the function and Request ID of a Convex server error", () => {
    expect(
      scrubText(
        '[CONVEX M(registrations:register)] [Request ID: 1a2b] Server Error\nArgumentValidationError: Object contains extra field `x`.\nObject: {attendeeName: "Ada Lovelace"}\n  Called by client',
      ),
    ).toBe("[CONVEX M(registrations:register)] [Request ID: 1a2b] Server Error");
    expect(
      scrubText("[CONVEX Q(events:getPublic)] Server Error\nUncaught Error: ada@example.com"),
    ).toBe("[CONVEX Q(events:getPublic)] Server Error");
  });
});
