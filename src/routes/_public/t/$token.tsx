import { createFileRoute, notFound } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import type { QueryClient } from "@tanstack/react-query";
import { ticketByAccessTokenQuery } from "@/features/tickets/queries";
import { TicketPage } from "@/features/tickets/ticket-page";
import { NOINDEX_META } from "@/lib/seo";

/**
 * Loads the Ticket for the page being rendered and starts its first Rolling QR code, without waiting
 * for that code, or answers not found when the token opens no Ticket. In the browser it does nothing: the page shows its skeleton and loads both itself.
 */
const loadPageTicket = createIsomorphicFn()
  .server(async (queryClient: QueryClient, token: string) => {
    const { startPageRollingQr } = await import("@/features/tickets/page-rolling-qr");
    const pageQr = startPageRollingQr(token);

    const ticket = await queryClient.query({
      ...ticketByAccessTokenQuery(token),
      staleTime: "static",
    });

    if (ticket === null) throw notFound();

    return { pageQr };
  })
  .client(() => ({ pageQr: undefined }));

/** Private noindex route rendering a Participant's Ticket and Rolling QR code for `/t/$token`. */
export const Route = createFileRoute("/_public/t/$token")({
  staticData: { cover: "tall" },
  loader: async ({ context, params }) => await loadPageTicket(context.queryClient, params.token),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({ meta: [NOINDEX_META] }),
  component: TicketRoute,
});

function TicketRoute() {
  const { token } = Route.useParams();
  const { pageQr } = Route.useLoaderData();

  return <TicketPage token={token} pageQr={pageQr} />;
}
