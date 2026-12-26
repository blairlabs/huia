import { QueryClient } from "@tanstack/react-query";
import { ConvexError } from "convex/values";
import { afterEach, expect, test, vi } from "vite-plus/test";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { loadPageTicket } = await import("@/features/tickets/load-page-ticket");
const { ticketByAccessTokenQuery } = await import("@/features/tickets/queries");

const PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";

const TICKET = {
  registration: { attendeeName: "Ana Moana" },
  restriction: null,
  checkedInAt: null,
};

type Ticket = Omit<typeof TICKET, "restriction" | "checkedInAt"> & {
  restriction: string | null;
  checkedInAt: number | null;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Loads a page's Ticket with Convex answering `answer`, and reports what the page would hold. */
async function loadAs(userAgent: string | undefined, answer: Ticket | Error | null = TICKET) {
  const issueCode = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      Response.json({
        status: "success",
        value: { payload: "events-ticket:v1:ticket:12345678", expiresAt: 30_000, serverTime: 0 },
      }),
    ),
  );

  vi.stubGlobal("fetch", issueCode);

  const loadTicket = vi.fn<() => Promise<Ticket | null>>(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );

  const queryClient = new QueryClient({
    defaultOptions: { queries: { queryFn: loadTicket, retry: false } },
  });

  const { pageQr } = await loadPageTicket(queryClient, "s3cret", userAgent);

  return {
    qr: await pageQr,
    ticket: queryClient.getQueryData(ticketByAccessTokenQuery("s3cret").queryKey),
    convexCalls: issueCode.mock.calls.length + loadTicket.mock.calls.length,
  };
}

test("a phone gets the Ticket and its first Rolling QR code with the page", async () => {
  await expect(loadAs(PHONE)).resolves.toEqual({
    qr: { payload: "events-ticket:v1:ticket:12345678", scannableForMs: 60_000 },
    ticket: TICKET,
    convexCalls: 2,
  });
});

test.for([
  "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  "WhatsApp/2.23.20.0",
  "facebookexternalhit/1.1 Facebot Twitterbot/1.0",
  "Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5",
])(
  "a link preview by %s gets no Ticket details or code, and calls Convex for neither",
  async (bot) => {
    await expect(loadAs(bot)).resolves.toEqual({
      qr: undefined,
      ticket: undefined,
      convexCalls: 0,
    });
  },
);

test("a Ticket link that opens no Ticket is not found", async () => {
  await expect(loadAs(PHONE, null)).rejects.toMatchObject({ isNotFound: true });
});

test.for([
  { state: "suspended", change: { restriction: "suspended" } },
  { state: "void", change: { restriction: "void" } },
  { state: "checked-in", change: { checkedInAt: 1 } },
])("a $state Ticket's page gets no code, even when one was issued", async ({ change }) => {
  await expect(loadAs(PHONE, { ...TICKET, ...change })).resolves.toMatchObject({
    qr: undefined,
    ticket: change,
  });
});

test("a link that Convex refuses to look up is not found", async () => {
  await expect(loadAs(PHONE, new ConvexError("Input is too long"))).rejects.toMatchObject({
    isNotFound: true,
  });
});

test("a failed request is a failed page, not a missing Ticket", async () => {
  await expect(loadAs(PHONE, new Error("fetch failed"))).rejects.toThrow("fetch failed");
});
