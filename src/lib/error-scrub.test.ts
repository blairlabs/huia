import { describe, expect, it } from "vite-plus/test";
import type { ErrorEvent } from "@sentry/react";
import { ConvexError } from "convex/values";
import {
  prepareErrorEvent,
  scrubBreadcrumb,
  scrubErrorEvent,
  scrubText,
  scrubUrl,
} from "@/lib/error-scrub";

const ORIGIN = "https://trestle.example";

function errorEvent(event: Partial<ErrorEvent>): ErrorEvent {
  return { type: undefined, ...event };
}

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
  it("redacts email addresses, Ticket tokens and query strings inside a message", () => {
    expect(
      scrubText(`ada.lovelace+fair@example.co.nz failed at ${ORIGIN}/t/tok_secret123?cs=cs_1 now`),
    ).toBe(`[email] failed at ${ORIGIN}/t/:token now`);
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

describe("scrubErrorEvent", () => {
  it("scrubs the request URL, the Referer header and drops everything else on the request", () => {
    const scrubbed = scrubErrorEvent(
      errorEvent({
        request: {
          url: `${ORIGIN}/t/tok_secret123`,
          headers: { Referer: `${ORIGIN}/auth/callback?code=c0de&state=st4te`, "User-Agent": "UA" },
          query_string: "code=c0de",
          data: { email: "ada@example.com" },
          cookies: { session: "s" },
        },
      }),
    );

    expect(scrubbed.request).toEqual({
      url: `${ORIGIN}/t/:token`,
      method: undefined,
      headers: { Referer: `${ORIGIN}/auth/callback`, "User-Agent": "UA" },
    });
  });

  it("scrubs a stack frame whose filename is the page URL", () => {
    const scrubbed = scrubErrorEvent(
      errorEvent({
        exception: {
          values: [
            {
              type: "Error",
              value: "Script error for ada@example.com",
              stacktrace: {
                frames: [
                  {
                    filename: `${ORIGIN}/t/tok_secret123`,
                    abs_path: `${ORIGIN}/events/fair/success?cs=cs_live_abc`,
                    function: "?",
                  },
                ],
              },
            },
          ],
        },
      }),
    );

    const [exception] = scrubbed.exception?.values ?? [];

    expect(exception?.value).toBe("Script error for [email]");
    expect(exception?.stacktrace?.frames).toEqual([
      {
        filename: `${ORIGIN}/t/:token`,
        abs_path: `${ORIGIN}/events/fair/success`,
        function: "?",
      },
    ]);
  });

  it("drops the serialized copy of a thrown object", () => {
    const scrubbed = scrubErrorEvent(
      errorEvent({
        extra: { __serialized__: { email: "ada@example.com", ticket: "/t/tok_secret123" } },
      }),
    );

    expect(scrubbed.extra).toBeUndefined();
  });

  it("redacts the event message", () => {
    expect(scrubErrorEvent(errorEvent({ message: "No ticket for ada@example.com" })).message).toBe(
      "No ticket for [email]",
    );
  });
});

describe("scrubBreadcrumb", () => {
  it("scrubs navigation and fetch URLs", () => {
    expect(
      scrubBreadcrumb({
        category: "navigation",
        data: { from: "/auth/callback?code=c0de&state=st4te", to: "/t/tok_secret123" },
      }).data,
    ).toEqual({ from: "/auth/callback", to: "/t/:token" });

    expect(
      scrubBreadcrumb({
        category: "fetch",
        data: { url: `${ORIGIN}/events/fair/preview?token=prev_abc`, status_code: 200 },
      }).data,
    ).toEqual({ url: `${ORIGIN}/events/fair/preview`, status_code: 200 });
  });
});

describe("prepareErrorEvent", () => {
  it("drops errors meant for the person using Trestle", () => {
    expect(prepareErrorEvent(errorEvent({}), new ConvexError("Event not found"))).toBeNull();
  });

  it("groups a hidden Convex server error by its function", () => {
    const cause = new Error("[CONVEX M(checkIns:checkIn)] [Request ID: 1a2b] Server Error");

    expect(prepareErrorEvent(errorEvent({ tags: { page: "check-in" } }), cause)).toMatchObject({
      tags: { page: "check-in", convex_function: "checkIns:checkIn" },
      fingerprint: ["convex-function", "checkIns:checkIn"],
    });
  });

  it("scrubs a bug from the browser without a Convex tag", () => {
    const event = prepareErrorEvent(
      errorEvent({ message: "Broke for ada@example.com" }),
      new Error("Broke"),
    );

    expect(event?.message).toBe("Broke for [email]");
    expect(event?.fingerprint).toBeUndefined();
  });
});
