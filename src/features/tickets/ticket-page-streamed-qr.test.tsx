import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRouter } from "@tanstack/react-router";
import { createRequestHandler } from "@tanstack/react-router/ssr/server";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { afterEach, expect, test, vi } from "vite-plus/test";
import type { api } from "@/convex/_generated/api";
import { ticketByAccessTokenQuery } from "@/features/tickets/queries";
import { TicketPage } from "@/features/tickets/ticket-page";
import type { PageRollingQr } from "@/features/tickets/use-page-rolling-qr";
import { renderPage } from "@/lib/render-page";
import { asId } from "@/shared/ids";

const TICKET: FunctionReturnType<typeof api.tickets.getByAccessToken> = {
  registration: {
    _id: asId<"registrations">("registration"),
    _creationTime: 0,
    eventId: asId<"events">("event"),
    attendeeName: "Ana Moana",
    attendeeEmail: "ana@example.com",
    fieldValues: {},
    createdDay: 0,
    createdDayShard: 0,
    nameSortKey: "ana moana",
    searchText: "Ana Moana ana@example.com",
    updatedAt: 0,
  },
  event: { name: "Tech Night", slug: "tech-night", location: "Library", startDate: 0 },
  org: {
    _id: asId<"organizations">("org"),
    name: "Wrenfield Commons",
    timeZone: "Pacific/Auckland",
    accentColor: undefined,
    links: [],
    iconUrl: null,
  },
  restriction: null,
  checkedInAt: null,
  hasPaymentReceipt: false,
};

afterEach(() => {
  vi.restoreAllMocks();
});

/** Renders the Ticket page on the server with its Ticket loaded. */
async function streamTicketPage(pageQr: PageRollingQr) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { queryFn: () => Promise.resolve(TICKET) } },
  });

  queryClient.setQueryData(ticketByAccessTokenQuery("s3cret").queryKey, TICKET);
  const convex = new ConvexReactClient("https://happy-animal-123.convex.cloud");

  const root = createRootRoute({
    component: () => (
      <ConvexProvider client={convex}>
        <QueryClientProvider client={queryClient}>
          <TicketPage token="s3cret" pageQr={pageQr} />
        </QueryClientProvider>
      </ConvexProvider>
    ),
  });

  const response = await createRequestHandler({
    createRouter: () => createRouter({ routeTree: root, isServer: true }),
    request: new Request("https://huia.example/"),
  })(renderPage);

  if (!response.body) throw new Error("The Ticket page has no body");

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();

  /** Reads the page until it has sent `text`, or to its end, and returns what it read. */
  return async function readUntil(text?: string) {
    let html = "";

    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      html += chunk.value;

      if (text !== undefined && html.includes(text)) break;
    }

    return html;
  };
}

test("the Ticket is sent before its Rolling QR code, which follows in the same page", async () => {
  const pageQr = Promise.withResolvers<Awaited<PageRollingQr>>();
  const readUntil = await streamTicketPage(pageQr.promise);
  const beforeCode = await readUntil("Ana Moana");

  expect(beforeCode).toContain("Ana Moana");
  expect(beforeCode).not.toContain('aria-label="Ticket QR code"');

  pageQr.resolve({ payload: "events-ticket:v1:ticket:12345678", scannableForMs: 42_000 });

  const afterCode = await readUntil();

  expect(afterCode).toContain('aria-label="Ticket QR code"');
  expect(afterCode).toContain('class="streamed-qr" style="animation-delay:42000ms"');
});

test("a page that got no Rolling QR code shows the Ticket with the code's placeholder", async () => {
  const readUntil = await streamTicketPage(Promise.resolve(undefined));
  const html = await readUntil();

  expect(html).toContain("Ana Moana");
  expect(html).not.toContain('aria-label="Ticket QR code"');
  expect(html).not.toContain("Could not refresh QR code");
});
