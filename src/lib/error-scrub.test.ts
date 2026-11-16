import { describe, expect, it } from "vite-plus/test";
import type { ErrorEvent } from "@sentry/react";
import { scrubBreadcrumb, scrubErrorEvent, scrubText, scrubUrl } from "@/lib/error-scrub";

const ORIGIN = "https://lectern.example";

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
